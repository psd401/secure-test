#!/usr/bin/env bash
# A READ-ONLY ad-hoc query against Aurora from a laptop, in one shell:
#
#   design-tool/infra/scripts/query-aurora.sh <file.sql>
#   STACK=SecureTestDesignToolStaging design-tool/infra/scripts/query-aurora.sh <file.sql>
#
# The cluster has no public address, so the query goes through a tunnel: this
# starts a one-off task on the app service's own task definition (entrypoint
# mode `hold-open`, which does nothing but wait), forwards a local port
# through it to the cluster with SSM, runs the file inside a read-only
# session, and stops the task on ANY exit (normal, error, Ctrl-C). A run that
# is killed outright leaves a task that ends by itself after 15 minutes. No
# security group is touched, and the rows come back over the tunnel to this
# terminal, never into the task's log.
#
# Nothing in this file is a secret: everything is looked up by name at run
# time with the caller's own AWS credentials (`aws sso login` first). Needs
# AWS's Session Manager plugin (`brew install --cask session-manager-plugin`).
#
# Read-only is enforced at the database, not by convention:
# `default_transaction_read_only = on` is set on the session before the file
# runs, so any INSERT / UPDATE / DELETE / DDL fails; a file that tries to
# switch the setting back is refused before it runs. For writes use the
# migration path or the in-VPC one-off runner (oneoff-aurora.sh).
#
# Env: AWS_REGION (default us-west-2), STACK (default SecureTestDesignTool),
#      LOCAL_PORT (default 15432).
set -euo pipefail

SQL="${1:?usage: query-aurora.sh <file.sql>}"
[ -f "$SQL" ] || { echo "no such file: $SQL" >&2; exit 2; }
if grep -qiE 'transaction_read_only|set +session +characteristics' "$SQL"; then
  echo "refusing: $SQL touches the read-only setting" >&2; exit 2
fi
for tool in aws jq psql session-manager-plugin; do
  command -v "$tool" >/dev/null || { echo "missing: $tool" >&2; exit 2; }
done

export AWS_REGION="${AWS_REGION:-us-west-2}"
STACK="${STACK:-SecureTestDesignTool}"
LOCAL_PORT="${LOCAL_PORT:-15432}"
HOLD_MINUTES=15

port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$LOCAL_PORT") 2>/dev/null; }

# Something else answering here would be sent the cluster's password.
if port_open; then
  echo "local port $LOCAL_PORT is in use — set LOCAL_PORT to a free one" >&2; exit 2
fi
aws sts get-caller-identity --query Arn --output text >/dev/null \
  || { echo "AWS credentials missing or expired — aws sso login first" >&2; exit 2; }

CLUSTER=$(aws ecs list-clusters \
  --query "clusterArns[?contains(@, '${STACK}-')] | [0]" --output text)
[ -n "$CLUSTER" ] && [ "$CLUSTER" != "None" ] \
  || { echo "no ECS cluster for stack $STACK" >&2; exit 1; }
SERVICE=$(aws ecs list-services --cluster "$CLUSTER" --query 'serviceArns[0]' --output text)
read -r TASKDEF SUBNETS SGS < <(aws ecs describe-services \
  --cluster "$CLUSTER" --services "$SERVICE" \
  --query 'services[0].[taskDefinition, join(`,`, networkConfiguration.awsvpcConfiguration.subnets), join(`,`, networkConfiguration.awsvpcConfiguration.securityGroups)]' \
  --output text)

# The cluster secret is the one the app's own task definition reads its
# password from, so the query reaches the database that stack's app uses.
# (Its generated name is not a fixed prefix: the staging stack's is cut short.)
SECRET_ARN=$(aws ecs describe-task-definition --task-definition "$TASKDEF" \
  --query "taskDefinition.containerDefinitions[?name=='web'] | [0].secrets[?name=='DB_PASSWORD'] | [0].valueFrom" \
  --output text)
SECRET_ARN="${SECRET_ARN%:password::}"
[ -n "$SECRET_ARN" ] && [ "$SECRET_ARN" != "None" ] \
  || { echo "cluster secret not found for stack $STACK" >&2; exit 1; }
SECRET=$(aws secretsmanager get-secret-value --secret-id "$SECRET_ARN" --query SecretString --output text)
DB_HOST=$(jq -r .host <<<"$SECRET")
DB_PORT=$(jq -r .port <<<"$SECRET")

TASK=""
TUNNEL=""
cleanup() {
  trap - EXIT INT TERM
  if [ -n "$TUNNEL" ]; then
    # The AWS CLI runs the plugin as its child; end both.
    pkill -P "$TUNNEL" 2>/dev/null || true
    kill "$TUNNEL" 2>/dev/null || true
  fi
  if [ -n "$TASK" ]; then
    if aws ecs stop-task --cluster "$CLUSTER" --task "$TASK" \
      --reason "query-aurora.sh finished" >/dev/null; then
      echo "tunnel task stopped"
    else
      echo "could not stop task ${TASK##*/} — it ends by itself within $HOLD_MINUTES min" >&2
    fi
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "starting a tunnel task for this query"
TASK=$(aws ecs run-task \
  --cluster "$CLUSTER" \
  --launch-type FARGATE \
  --task-definition "$TASKDEF" \
  --enable-execute-command \
  --network-configuration "awsvpcConfiguration={subnets=[${SUBNETS}],securityGroups=[${SGS}],assignPublicIp=ENABLED}" \
  --overrides "{\"containerOverrides\":[{\"name\":\"web\",\"command\":[\"node\",\"design-tool/scripts/docker-entrypoint.mjs\",\"hold-open\",\"$HOLD_MINUTES\"]}]}" \
  --started-by "query-aurora" \
  --query 'tasks[0].taskArn' --output text)
[ -n "$TASK" ] && [ "$TASK" != "None" ] || { TASK=""; echo "the tunnel task did not start" >&2; exit 1; }

# The task is usable once the SSM agent beside the container is running.
RUNTIME_ID=""
for _ in $(seq 1 36); do
  read -r STATUS AGENT ID < <(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$TASK" \
    --query "tasks[0].[lastStatus, containers[?name=='web'] | [0].managedAgents[?name=='ExecuteCommandAgent'] | [0].lastStatus, containers[?name=='web'] | [0].runtimeId]" \
    --output text)
  if [ "$STATUS" = "STOPPED" ]; then
    echo "the tunnel task stopped early: $(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$TASK" \
      --query 'tasks[0].stoppedReason' --output text)" >&2
    echo "(exit code 64 in its log = the deployed image predates the hold-open mode; deploy first)" >&2
    TASK=""; exit 1
  fi
  if [ "$AGENT" = "RUNNING" ]; then RUNTIME_ID="$ID"; break; fi
  sleep 5
done
[ -n "$RUNTIME_ID" ] || { echo "the tunnel task was not ready after 3 min" >&2; exit 1; }

aws ssm start-session \
  --target "ecs:${CLUSTER##*/}_${TASK##*/}_${RUNTIME_ID}" \
  --document-name AWS-StartPortForwardingSessionToRemoteHost \
  --parameters "{\"host\":[\"$DB_HOST\"],\"portNumber\":[\"$DB_PORT\"],\"localPortNumber\":[\"$LOCAL_PORT\"]}" \
  </dev/null >/dev/null &
TUNNEL=$!
for _ in $(seq 1 30); do
  port_open && break
  kill -0 "$TUNNEL" 2>/dev/null || { echo "the tunnel closed before it opened" >&2; exit 1; }
  sleep 1
done
port_open || { echo "the tunnel did not open" >&2; exit 1; }

PGUSER=$(jq -r .username <<<"$SECRET")
PGPASSWORD=$(jq -r .password <<<"$SECRET")
PGDATABASE=$(jq -r .dbname <<<"$SECRET")
export PGUSER PGPASSWORD PGDATABASE PGHOST=127.0.0.1 PGPORT="$LOCAL_PORT" PGSSLMODE=require
unset SECRET

# Staging may be paused at 0 ACU: the first connect can take ~30 s.
for i in 1 2 3 4 5 6; do
  psql -Atc "select 1" >/dev/null 2>&1 && break
  echo "cluster resuming… ($i)"; sleep 10
done

# One connection, so the session-level read-only setting covers every
# statement in the file. PAGER=cat: no "(END)" prompt waiting on a keypress.
PAGER=cat psql -v ON_ERROR_STOP=1 \
  -c "set default_transaction_read_only = on" \
  -f "$SQL"
