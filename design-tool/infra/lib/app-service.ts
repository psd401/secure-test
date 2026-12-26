import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as ecsPatterns from "aws-cdk-lib/aws-ecs-patterns";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as ecrAssets from "aws-cdk-lib/aws-ecr-assets";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as ses from "aws-cdk-lib/aws-ses";
import * as sns from "aws-cdk-lib/aws-sns";
import { Construct } from "constructs";
import { execFileSync } from "node:child_process";

/** The checkout's HEAD commit, or "" when git is unavailable (e.g. a CI export). */
function gitHead(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

export interface AppServiceProps {
  readonly envName: string;
  /** The stack VPC; tasks run in its PUBLIC subnets with public IPs (ADR
   * 0014's no-NAT stance — the service SG only admits the ALB anyway). */
  readonly vpc: ec2.IVpc;
  /** The Aurora cluster's credentials secret; its JSON keys are injected as
   * DB_* env vars and the boot shim assembles DATABASE_URL (slice 3). */
  readonly databaseSecret: secretsmanager.ISecret;
  /** The Aurora cluster's SG; this construct adds the one ingress rule that
   * lets the service in on 5432 (same shape as the importer's rule). */
  readonly databaseSecurityGroup: ec2.ISecurityGroup;
  /** Slice 31's asset bucket — STORAGE_PROVIDER=s3 target (container disk
   * is ephemeral). */
  readonly assetBucketName: string;
  /** Slice 31's asset-bucket managed policy — attaching it here closes ADR
   * 0008's "attach to the app role when app compute lands" step. */
  readonly assetAccessPolicy: iam.IManagedPolicy;
  /** Bedrock guardrail id (ADR 0011); ApplyGuardrail is scoped to it. */
  readonly guardrailId: string;
  /** Web OAuth client id (GCP "secure-test design tool"). Not a secret —
   * but James-held, so it arrives via cdk context, not the repo. */
  readonly oidcWebClientId?: string;
  /** Native client id (GCP "secure-test macOS client"). BOTH ids must be in
   * OIDC_AUDIENCE or the client's /api/auth/exchange breaks (plan slice 3). */
  readonly oidcNativeClientId?: string;
  /** ECS slice 4: the app's public origin host. Required — no default is
   * committed to source (see cdk.context.json.example); a friendlier name
   * + final domain are a post-pilot decision (nothing in the DB stores the
   * origin — a rename costs cert, one GCP redirect URI,
   * OIDC_REDIRECT_URI, SECURE_TEST_SERVER and one re-sign-in). */
  readonly domainName: string;
  /** Access slice 2 (D-1): ADMIN_EMAILS for the task env. "" = nobody. */
  readonly adminEmails: string;
  /** Competency assessments (D-14): COMPETENCY_ADMIN_EMAILS for the task env. "" = nobody. */
  readonly competencyAdminEmails: string;
  /** Observability slice 1 (docs/observability-design.md): the shared
   * alarm/feedback topic. Granted sns:Publish on the task role, exposed as
   * NOTIFY_TOPIC_ARN, and the target for every alarm this construct
   * creates. */
  readonly notifyTopic: sns.ITopic;
  /** Safeguarding alerts slice 4: CC'd on every alert email while the pilot
   * lasts — the maintainer address the `notifyEmail` context key already
   * holds (James, 2026-10-01). "" = nobody. */
  readonly safeguardingCcEmails: string;
  /** Renderer slice 2 (D-7): the staging service. Deploys leave its task
   * count where `staging.sh up | down` put it, no alarms (a scaled-down service
   * would page), no gradebook (staging must never write to the live
   * PowerSchool) and no email (the SES identity needs DKIM records in the
   * zone). False = production, unchanged. */
  readonly staging: boolean;
}

/** Name of the James-created app secret (slice 3). Keys:
 * DESIGN_TOOL_SESSION_SECRET, DESIGN_TOOL_PKCE_SECRET,
 * DESIGN_TOOL_DELIVERY_SECRET, OIDC_CLIENT_SECRET. Values never enter the
 * repo; create + fill before the first deploy:
 *   aws secretsmanager create-secret --name <name> --secret-string '{...}'
 */
export function appSecretName(envName: string): string {
  return `secure-test-design-tool/${envName}/app-env`;
}

// ECS deploy slices 2-4 (docs/ecs-deploy-plan.md): the first app compute.
//
// One Fargate task behind a public ALB, image built from the repo-root
// Dockerfile (design-tool/Dockerfile — the bun workspace needs packages/ in
// context). ARM64 throughout: local verifies ran on colima/arm64 and
// Fargate ARM is the cheaper tier; the DockerImageAsset platform and the
// task runtimePlatform must agree or the task crashes on exec format.
//
// HTTPS is load-bearing, not cosmetic: session/PKCE cookies are `secure`
// under NODE_ENV=production (lib/auth/session.ts), so a plain-HTTP origin
// fails sign-in with missing_pkce_cookie. The cert is DNS-validated and the
// psd401.ai zone lives OUTSIDE this stack — the first deploy pauses in
// CREATE_IN_PROGRESS on the certificate until James adds the validation
// CNAME (console → Certificate Manager → the pending cert shows it).
export class AppService extends Construct {
  public readonly service: ecsPatterns.ApplicationLoadBalancedFargateService;
  public readonly taskRole: iam.Role;

  constructor(scope: Construct, id: string, props: AppServiceProps) {
    super(scope, id);

    const stack = cdk.Stack.of(this);

    const image = new ecrAssets.DockerImageAsset(this, "Image", {
      // Repo root — .dockerignore there keeps .env*, storage/ and the poc
      // trees out of the context.
      directory: path.join(__dirname, "..", "..", ".."),
      file: "design-tool/Dockerfile",
      platform: ecrAssets.Platform.LINUX_ARM64,
      // Build stamp for /api/health and feedback.app_commit. Read at synth;
      // the asset hash already changes with every source edit, so stamping
      // the commit does not cause extra rebuilds on its own.
      buildArgs: { APP_COMMIT: gitHead() },
    });

    // Explicit task role so the grants below are attached to a construct we
    // own (the pattern would otherwise synthesize an empty one).
    this.taskRole = new iam.Role(this, "TaskRole", {
      assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
      description:
        "Design-tool app task role: asset bucket, Bedrock models, guardrail.",
    });

    // ADR 0008's deferred step: the asset bucket policy finally has compute
    // to attach to.
    this.taskRole.addManagedPolicy(props.assetAccessPolicy);

    // Bedrock (ADR 0007, slice 27 wiring): SigV4 InvokeModel/Converse on the
    // `us.` cross-region inference profiles AND the underlying foundation
    // models — both ARNs are required (social-stories' proven policy shape).
    // Region is wildcarded because the us. profile routes cross-region.
    // Models: Sonnet 4.6 (item gen, PDF extract, essay score) + Haiku 4.5
    // (math translator) — the four BEDROCK_*_MODEL defaults in lib/ai — plus
    // Sonnet 5.5, which PDF import moves to once the comparison holds.
    this.taskRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          "arn:aws:bedrock:*::foundation-model/anthropic.claude-sonnet-4-6",
          "arn:aws:bedrock:*::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0",
          "arn:aws:bedrock:*::foundation-model/anthropic.claude-sonnet-5-5",
          `arn:aws:bedrock:*:${stack.account}:inference-profile/us.anthropic.claude-sonnet-4-6`,
          `arn:aws:bedrock:*:${stack.account}:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`,
          `arn:aws:bedrock:*:${stack.account}:inference-profile/us.anthropic.claude-sonnet-5-5`,
        ],
      }),
    );

    // Laptop queries (scripts/query-aurora.sh): the SSM agent in a one-off
    // task started with --enable-execute-command opens its channels as the
    // task role. These four actions take no resource scope. The service
    // itself does not enable execute-command, so its task runs no agent.
    this.taskRole.addToPolicy(
      new iam.PolicyStatement({
        actions: [
          "ssmmessages:CreateControlChannel",
          "ssmmessages:CreateDataChannel",
          "ssmmessages:OpenControlChannel",
          "ssmmessages:OpenDataChannel",
        ],
        resources: ["*"],
      }),
    );

    // Safeguarding guardrail (ADR 0011, slices 28-29).
    this.taskRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:ApplyGuardrail"],
        resources: [
          `arn:aws:bedrock:${stack.region}:${stack.account}:guardrail/${props.guardrailId}`,
        ],
      }),
    );

    // Observability slice 1: feedback (a later slice) and any future
    // server-side publish go through this one grant, scoped to the shared
    // topic — nothing broader.
    this.taskRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["sns:Publish"],
        resources: [props.notifyTopic.topicArn],
      }),
    );

    // Share notifications slice 3 (docs/share-notifications-design.md): the
    // SES domain identity for the app hostname, sender no-reply@<host> (IT,
    // 2026-09-30: option A — app mail kept apart from the district domain).
    // Easy DKIM; NO Route 53 records — IT runs the zone and adds the three
    // DKIM CNAMEs printed as outputs below. No custom MAIL FROM: DKIM alone
    // aligns for DMARC. Until the CNAMEs verify and SES leaves the sandbox a
    // send fails; lib/email/shareNotifications.ts logs that as a warn and the
    // share itself still succeeds.
    const emailIdentity = props.staging
      ? undefined
      : new ses.EmailIdentity(this, "EmailIdentity", {
          identity: ses.Identity.domain(props.domainName),
        });
    if (emailIdentity) {
      this.taskRole.addToPolicy(
        new iam.PolicyStatement({
          actions: ["ses:SendEmail"],
          resources: [
            `arn:aws:ses:${stack.region}:${stack.account}:identity/${props.domainName}`,
          ],
        }),
      );
    }

    // Observability slice 1: an explicit log group (30-day retention —
    // logs may carry student ids per request/session, the DB tables are
    // the durable record) in place of the CDK-generated one, which had no
    // retention and grew forever.
    const logGroup = new logs.LogGroup(this, "AppLogGroup", {
      logGroupName: `/ecs/secure-test-design-tool-${props.envName}`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const cluster = new ecs.Cluster(this, "Cluster", {
      vpc: props.vpc,
      containerInsightsV2: ecs.ContainerInsights.DISABLED,
    });

    // DNS-validated cert for the placeholder domain. No hostedZone: the
    // validation CNAME is added by hand in the psd401.ai zone.
    const certificate = new acm.Certificate(this, "Certificate", {
      domainName: props.domainName,
      validation: acm.CertificateValidation.fromDns(),
    });

    // James creates + fills this one out-of-band (values never enter the
    // repo). fromSecretNameV2 only shapes an ARN — a missing secret shows
    // up as the task failing to start, not at synth.
    const appSecret = secretsmanager.Secret.fromSecretNameV2(
      this,
      "AppSecret",
      appSecretName(props.envName),
    );

    // Everything here matches a knob the app reads (validated against
    // lib/*): four provider selectors (all default "mock"), the guardrail
    // trio (GUARDRAIL_VERSION default is DRAFT — pin the validated v1),
    // storage, and OIDC. Model ids stay on their lib/ai defaults — set
    // BEDROCK_*_MODEL here only to override. OIDC_REDIRECT_URI lands in
    // slice 4 with the domain.
    const environment: Record<string, string> = {
      AWS_REGION: stack.region,
      STORAGE_PROVIDER: "s3",
      S3_BUCKET: props.assetBucketName,
      AI_PROVIDER: "bedrock",
      MATH_TRANSLATOR_PROVIDER: "bedrock",
      ESSAY_SCORER_PROVIDER: "bedrock",
      PDF_EXTRACTOR_PROVIDER: "bedrock",
      // Rubric upload (docs/rubric-upload-design.md, slice 1).
      RUBRIC_EXTRACTOR_PROVIDER: "bedrock",
      GUARDRAIL_PROVIDER: "bedrock",
      // Safeguarding alerts (docs/safeguarding-alerts-design.md, slice 1):
      // the Haiku 4.5 hand-in screener — already covered by the Haiku grant
      // above.
      SAFEGUARDING_SCREENER_PROVIDER: "bedrock",
      GUARDRAIL_ID: props.guardrailId,
      GUARDRAIL_VERSION: "1",
      OIDC_ISSUER: "https://accounts.google.com",
      // Explicit — do not trust origin derivation behind the ALB (plan
      // slice 3). Must match the redirect URI James adds to the web OAuth
      // client in GCP.
      OIDC_REDIRECT_URI: `https://${props.domainName}/api/auth/callback`,
      // Observability slice 1: feedback (a later slice) publishes here;
      // the sns:Publish grant above is scoped to the same ARN.
      NOTIFY_TOPIC_ARN: props.notifyTopic.topicArn,
      // Slice 3: the feedback route publishes through the sns provider
      // (mock is the default everywhere else — tests, dev).
      NOTIFY_PROVIDER: "sns",
      // Access slice 2 (docs/access-model-design.md, D-1): the system-admin
      // list. Set ALWAYS, even empty, so the variable's value is the
      // deployment's statement about who is an admin rather than something
      // inherited from whatever the last task definition happened to carry.
      ADMIN_EMAILS: props.adminEmails,
      // Competency assessments (D-14): Assessment staff, set explicitly on
      // every deploy for the same reason as ADMIN_EMAILS above.
      COMPETENCY_ADMIN_EMAILS: props.competencyAdminEmails,
      // Gradebook push: Send to gradebook is shown only when this is set
      // explicitly (GB-1). `live` = the production PowerSchool plugin, for
      // every teacher with edit access (James, 2026-09-29).
      // Staging leaves it unset: no Send button, and no path to the live
      // PowerSchool.
      ...(props.staging ? {} : { GRADEBOOK_PROVIDER: "live" }),
      // Staging only: the marker scripts/seed-staging.ts requires.
      ...(props.staging ? { SECURE_TEST_DEPLOYMENT: "staging" } : {}),
      // Renderer slices 3 / 4e (docs/server-delivered-renderer-design.md
      // D-3 / D-11): delivery bundles name the signed renderer
      // (renderers/current.json in the asset bucket, signed and uploaded by
      // `deploy.sh` on every stack, D-12). On for staging AND production: a
      // v2.0 client refuses a bundle without the field (D-11), so production
      // serves it before v2.0 ships; v1.x clients ignore it. Until a pointer
      // exists the bundle simply omits the field. The task role's
      // asset-access policy (Get on every object) already covers renderers/*.
      RENDERER_DELIVERY: "on",
      // Share notifications slice 3: the ses grant above is scoped to this
      // sender's domain identity. Staging has no identity, so no email.
      ...(props.staging
        ? {}
        : { EMAIL_PROVIDER: "ses", EMAIL_FROM: `no-reply@${props.domainName}` }),
      // Safeguarding alerts slice 4: the maintainer's CC on alert emails.
      SAFEGUARDING_CC_EMAILS: props.safeguardingCcEmails,
    };
    if (props.oidcWebClientId) {
      environment.OIDC_CLIENT_ID = props.oidcWebClientId;
      // Both ids, or the native client's /api/auth/exchange rejects its
      // token (plan slice 3).
      environment.OIDC_AUDIENCE = [
        props.oidcWebClientId,
        ...(props.oidcNativeClientId ? [props.oidcNativeClientId] : []),
      ].join(",");
    }

    // ECS-native injection: the execution role gets the read grants, the
    // container sees plain env vars, and nothing secret is in the template.
    const secrets: Record<string, ecs.Secret> = {
      DB_HOST: ecs.Secret.fromSecretsManager(props.databaseSecret, "host"),
      DB_PORT: ecs.Secret.fromSecretsManager(props.databaseSecret, "port"),
      DB_NAME: ecs.Secret.fromSecretsManager(props.databaseSecret, "dbname"),
      DB_USER: ecs.Secret.fromSecretsManager(props.databaseSecret, "username"),
      DB_PASSWORD: ecs.Secret.fromSecretsManager(
        props.databaseSecret,
        "password",
      ),
      DESIGN_TOOL_SESSION_SECRET: ecs.Secret.fromSecretsManager(
        appSecret,
        "DESIGN_TOOL_SESSION_SECRET",
      ),
      DESIGN_TOOL_PKCE_SECRET: ecs.Secret.fromSecretsManager(
        appSecret,
        "DESIGN_TOOL_PKCE_SECRET",
      ),
      DESIGN_TOOL_DELIVERY_SECRET: ecs.Secret.fromSecretsManager(
        appSecret,
        "DESIGN_TOOL_DELIVERY_SECRET",
      ),
      OIDC_CLIENT_SECRET: ecs.Secret.fromSecretsManager(
        appSecret,
        "OIDC_CLIENT_SECRET",
      ),
    };

    // Gradebook push secrets — production only (staging's secret never
    // carries the PowerSchool credentials).
    if (!props.staging) {
      Object.assign(secrets, {
        // Gradebook push (docs/gradebook-push-design.md): the PRODUCTION
        // PowerSchool plugin, added to the app secret by the maintainer's
        // hidden-prompt script. The base URL rides in the secret too so the
        // district hostname stays out of the repo. A key missing from the
        // secret stops the task from starting — add all three before a deploy.
        POWERSCHOOL_BASE_URL: ecs.Secret.fromSecretsManager(
          appSecret,
          "POWERSCHOOL_BASE_URL",
        ),
        POWERSCHOOL_CLIENT_ID: ecs.Secret.fromSecretsManager(
          appSecret,
          "POWERSCHOOL_CLIENT_ID",
        ),
        POWERSCHOOL_CLIENT_SECRET: ecs.Secret.fromSecretsManager(
          appSecret,
          "POWERSCHOOL_CLIENT_SECRET",
        ),
      });
    }

    this.service = new ecsPatterns.ApplicationLoadBalancedFargateService(
      this,
      "Service",
      {
        cluster,
        desiredCount: 1,
        // With one task, the 50% default would stop it before the
        // replacement starts; 100/200 = start-new-then-stop-old.
        minHealthyPercent: 100,
        maxHealthyPercent: 200,
        cpu: 512,
        memoryLimitMiB: 1024,
        runtimePlatform: {
          cpuArchitecture: ecs.CpuArchitecture.ARM64,
          operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
        },
        taskImageOptions: {
          image: ecs.ContainerImage.fromDockerImageAsset(image),
          containerPort: 3000,
          taskRole: this.taskRole,
          // NODE_ENV=production is baked into the image (Dockerfile).
          environment,
          secrets,
          // Observability slice 1: the explicit group above, in place of
          // the pattern's generated (retention-less) one.
          logDriver: ecs.LogDriver.awsLogs({
            logGroup,
            streamPrefix: "app",
          }),
        },
        // ADR 0014: public subnets, public IPs, no NAT. The service SG the
        // pattern creates admits ONLY the ALB SG on 3000.
        taskSubnets: { subnetType: ec2.SubnetType.PUBLIC },
        assignPublicIp: true,
        publicLoadBalancer: true,
        // Long AI requests (item gen) outlive the 60s default (plan risk
        // list) — 120s at the ALB.
        idleTimeout: cdk.Duration.seconds(120),
        // Roll back a deploy whose tasks never go healthy instead of
        // flapping forever.
        circuitBreaker: { rollback: true },
        // DS-1: the container applies migrations before it listens, so the
        // first health checks can land while Aurora wakes or a migration
        // runs. 120 s before a failing check counts (James, 2026-09-25).
        healthCheckGracePeriod: cdk.Duration.seconds(120),
        // Slice 4: HTTPS listener on the placeholder domain (decision 1.1)
        // + HTTP→HTTPS redirect. domainZone stays unset — the psd401.ai
        // zone is outside this stack, James adds the ALIAS/CNAME to the
        // ALB by hand (AlbDnsName output below).
        certificate,
        redirectHTTP: true,
      },
    );

    // Staging (D-7): no DesiredCount in the template, so CloudFormation
    // keeps whatever count `staging.sh up | down` last set instead of
    // resetting it on every deploy. A first create starts one task (the
    // ECS default); `staging.sh down` stops it. The pattern refuses an
    // explicit 0, hence the override rather than the prop.
    if (props.staging) {
      (this.service.service.node.defaultChild as ecs.CfnService).addPropertyDeletionOverride(
        "DesiredCount",
      );
    }

    // Dedicated no-auth no-DB endpoint (app/api/health/route.ts) — the
    // health check must not depend on the DB or a 0.5-ACU hiccup recycles
    // the task, and it should not cost an SSR render every probe.
    this.service.targetGroup.configureHealthCheck({
      path: "/api/health",
      healthyHttpCodes: "200",
    });

    // The one rule that lets app compute reach Aurora (mirrors the roster
    // importer's SG→SG rule; ClusterSg admits nothing else — no CIDR rules
    // since the 2026-09-01 infra slice). A one-off run-task on this task
    // definition with this SG is also how migrations reach the cluster
    // (README "Migrating Aurora").
    const serviceSg = this.service.service.connections.securityGroups[0];
    if (!serviceSg) {
      throw new Error("Fargate service synthesized without a security group");
    }
    props.databaseSecurityGroup.addIngressRule(
      serviceSg,
      ec2.Port.tcp(5432),
      "Design-tool Fargate service",
    );

    // Observability slice 1 (docs/observability-design.md): a structured
    // `level: "error"` log line is worth a metric the moment it's shipped
    // (slice 2), even though nothing writes one yet.
    const errorMetricFilter = new logs.MetricFilter(this, "ErrorMetricFilter", {
      logGroup,
      metricNamespace: "SecureTest",
      metricName: "ServerErrors",
      filterPattern: logs.FilterPattern.stringValue("$.level", "=", "error"),
      metricValue: "1",
    });

    // No alarms on staging (D-7): its service is scaled to zero between
    // uses, and HealthyHostCount would page on every scale-down.
    if (!props.staging) {
      new cloudwatch.Alarm(this, "ServerErrorsAlarm", {
        metric: errorMetricFilter.metric({
          statistic: "sum",
          period: cdk.Duration.minutes(5),
        }),
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator:
          cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription:
          'One or more `level: "error"` log lines in the last 5 minutes.',
      }).addAlarmAction(new cwActions.SnsAction(props.notifyTopic));

      new cloudwatch.Alarm(this, "TargetGroup5xxAlarm", {
        metric: this.service.targetGroup.metrics.httpCodeTarget(
          elbv2.HttpCodeTarget.TARGET_5XX_COUNT,
          { statistic: "sum", period: cdk.Duration.minutes(5) },
        ),
        threshold: 5,
        evaluationPeriods: 1,
        comparisonOperator:
          cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription:
          "5 or more ALB target-group 5xx responses in the last 5 minutes.",
      }).addAlarmAction(new cwActions.SnsAction(props.notifyTopic));

      // "Is anything serving?" — the ALB's HealthyHostCount on the target
      // group, which is free and already there (RunningTaskCount would need
      // Container Insights on the cluster). 2 x 1-minute periods: a deploy's
      // stop-then-start (minHealthyPercent 100 / maxHealthyPercent 200 above)
      // must not itself page. Missing data = breaching: no datapoints means
      // the target group is gone, which is the worst case.
      new cloudwatch.Alarm(this, "HealthyHostCountAlarm", {
        metric: this.service.targetGroup.metrics.healthyHostCount({
          statistic: "Minimum",
          period: cdk.Duration.minutes(1),
        }),
        threshold: 1,
        evaluationPeriods: 2,
        comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.BREACHING,
        alarmDescription:
          "Fewer than 1 healthy target behind the ALB for 2 consecutive minutes.",
      }).addAlarmAction(new cwActions.SnsAction(props.notifyTopic));
    }

    new cdk.CfnOutput(this, "AlbDnsName", {
      value: this.service.loadBalancer.loadBalancerDnsName,
      description: `ALB DNS name — CNAME target for ${props.domainName} in the psd401.ai zone.`,
    });

    // The three Easy DKIM CNAMEs for IT to add in the zone (IT, 2026-09-30:
    // "send me the 3 DKIM CNAME name/value pairs").
    if (emailIdentity) {
      [
        [emailIdentity.dkimDnsTokenName1, emailIdentity.dkimDnsTokenValue1],
        [emailIdentity.dkimDnsTokenName2, emailIdentity.dkimDnsTokenValue2],
        [emailIdentity.dkimDnsTokenName3, emailIdentity.dkimDnsTokenValue3],
      ].forEach(([name, value], i) => {
        new cdk.CfnOutput(this, `EmailDkimCname${i + 1}`, {
          value: cdk.Fn.join(" CNAME ", [name, value]),
          description: `SES DKIM record ${i + 1} of 3 for ${props.domainName} — IT adds it.`,
        });
      });
    }

    new cdk.CfnOutput(this, "AppOrigin", {
      value: `https://${props.domainName}`,
      description:
        "The app origin: OIDC_REDIRECT_URI's host, the GCP redirect URI, and the client's SECURE_TEST_SERVER.",
    });
  }
}
