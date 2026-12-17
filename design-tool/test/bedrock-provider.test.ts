// Bedrock providers (AWS SDK Converse + SigV4, ADRs 0007/0011). The
// `@aws-sdk/client-bedrock-runtime` module is mocked at module level so no AWS
// credentials / network access are required: a fake ConverseCommand captures
// its input and a fake BedrockRuntimeClient.send returns a staged Converse
// response. Tests focus on the Bedrock-specific seams — the `us.` inference
// profile default ids, the forced emit_item tool, the tolerant normalizer, the
// LaTeX strip, error wrapping, and the env selectors.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import * as bedrockRuntimeMod from "@aws-sdk/client-bedrock-runtime";
import { setLogSink } from "../lib/log";

// D-7 (docs/rubric-upload-design.md, slice 6): captures every structured log
// line emitted during this file's tests, same seam + module-scope-swap
// convention as test/server-error-record.test.ts — the sink is process-wide,
// so it is installed once here and restored on process exit rather than per
// test. `ai_usage` tests below reset the array themselves.
const logLines: Record<string, unknown>[] = [];
const restoreLogSink = setLogSink((line) => logLines.push(JSON.parse(line)));
process.on("exit", () => setLogSink(restoreLogSink));

interface ConverseResponse {
  output?: {
    message?: {
      content?: Array<{ text?: string; toolUse?: { name?: string; input?: unknown } }>;
    };
  };
  usage?: unknown;
  stopReason?: string;
  // ApplyGuardrail responses share this fake client + resolver (slice 29).
  action?: "NONE" | "GUARDRAIL_INTERVENED";
  assessments?: unknown[];
}
type Resolver =
  | { kind: "ok"; response: ConverseResponse }
  | { kind: "throw"; error: Error }
  // Never answers; rejects the way the SDK does when the abort signal fires.
  | { kind: "hang" };

let nextResolver: Resolver | null = null;
// Responses staged after the next one, for calls that send more than once
// (the essay scorer's one retry on an unreadable reply).
let queuedResolvers: Resolver[] = [];
const callLog: {
  modelId: string;
  system: unknown;
  messages: unknown;
  toolConfig: unknown;
  // Raw command input — guardrail tests read guardrailIdentifier/source/etc.
  input: Record<string, unknown>;
  // Whether send() got an abortSignal (the per-call timeout, 2026-10-18).
  hasAbortSignal: boolean;
}[] = [];

function setNextResponse(response: ConverseResponse) {
  nextResolver = { kind: "ok", response };
}
function setResponses(...responses: ConverseResponse[]) {
  const [first, ...rest] = responses.map((response): Resolver => ({ kind: "ok", response }));
  nextResolver = first ?? null;
  queuedResolvers = rest;
}
function setNextError(error: Error) {
  nextResolver = { kind: "throw", error };
}

class FakeAwsError extends Error {
  $metadata: { httpStatusCode: number };
  constructor(name: string, httpStatusCode: number, message: string) {
    super(message);
    this.name = name;
    this.$metadata = { httpStatusCode };
  }
}

class FakeConverseCommand {
  constructor(public input: Record<string, unknown>) {}
}
class FakeApplyGuardrailCommand {
  constructor(public input: Record<string, unknown>) {}
}

class FakeBedrockRuntimeClient {
  constructor(_config?: unknown) {}
  async send(command: { input: Record<string, unknown> }, options?: { abortSignal?: AbortSignal }) {
    callLog.push({
      hasAbortSignal: Boolean(options?.abortSignal),
      modelId: command.input.modelId as string,
      system: command.input.system,
      messages: command.input.messages,
      toolConfig: command.input.toolConfig,
      input: command.input,
    });
    if (!nextResolver) throw new Error("test forgot to stage a response");
    const r = nextResolver;
    nextResolver = queuedResolvers.shift() ?? null;
    if (r.kind === "throw") throw r.error;
    if (r.kind === "hang") {
      return new Promise<never>((_, reject) => {
        options?.abortSignal?.addEventListener("abort", () => {
          const e = new Error("The operation was aborted due to timeout");
          e.name = "TimeoutError";
          reject(e);
        });
      });
    }
    return r.response;
  }
}

mock.module("@aws-sdk/client-bedrock-runtime", () => ({
  ...bedrockRuntimeMod,
  BedrockRuntimeClient: FakeBedrockRuntimeClient,
  ConverseCommand: FakeConverseCommand,
  ApplyGuardrailCommand: FakeApplyGuardrailCommand,
}));

const itemResponse = (input: unknown): ConverseResponse => ({
  output: { message: { content: [{ toolUse: { name: "emit_item", input } }] } },
});
const textResponse = (text: string): ConverseResponse => ({
  output: { message: { content: [{ text }] } },
});

let originalProvider: string | undefined;
let originalItemModel: string | undefined;
let originalRegion: string | undefined;
let originalMathProvider: string | undefined;
let originalMathModel: string | undefined;
let originalGuardrailId: string | undefined;
let originalGuardrailVersion: string | undefined;
let originalGuardrailProvider: string | undefined;

beforeAll(() => {
  originalProvider = process.env.AI_PROVIDER;
  originalItemModel = process.env.BEDROCK_ITEM_MODEL;
  originalRegion = process.env.AWS_REGION;
  originalMathProvider = process.env.MATH_TRANSLATOR_PROVIDER;
  originalMathModel = process.env.BEDROCK_MATH_MODEL;
  originalGuardrailId = process.env.GUARDRAIL_ID;
  originalGuardrailVersion = process.env.GUARDRAIL_VERSION;
  originalGuardrailProvider = process.env.GUARDRAIL_PROVIDER;
});

afterAll(() => {
  const restore = (key: string, value: string | undefined): void => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  restore("AI_PROVIDER", originalProvider);
  restore("BEDROCK_ITEM_MODEL", originalItemModel);
  restore("AWS_REGION", originalRegion);
  restore("MATH_TRANSLATOR_PROVIDER", originalMathProvider);
  restore("BEDROCK_MATH_MODEL", originalMathModel);
  restore("GUARDRAIL_ID", originalGuardrailId);
  restore("GUARDRAIL_VERSION", originalGuardrailVersion);
  restore("GUARDRAIL_PROVIDER", originalGuardrailProvider);
});

beforeEach(() => {
  nextResolver = null;
  callLog.length = 0;
  process.env.GUARDRAIL_ID = "gr-test-123";
});

afterEach(() => {
  delete process.env.AI_PROVIDER;
  delete process.env.BEDROCK_ITEM_MODEL;
  delete process.env.MATH_TRANSLATOR_PROVIDER;
  delete process.env.BEDROCK_MATH_MODEL;
  delete process.env.GUARDRAIL_ID;
  delete process.env.GUARDRAIL_VERSION;
  delete process.env.GUARDRAIL_PROVIDER;
});

describe("bedrockItemProvider (Converse + tool use)", () => {
  test("defaults to the us. Sonnet 4.6 profile and forces the emit_item tool", async () => {
    setNextResponse(
      itemResponse({
        type: "multiple_choice_single",
        stem: "What is 2 + 2?",
        choices: [
          { id: "a", text: "3" },
          { id: "b", text: "4" },
          { id: "c", text: "5" },
          { id: "d", text: "22" },
        ],
        correct_choice_ids: ["b"],
      }),
    );
    const { bedrockItemProvider } = await import("../lib/ai/bedrockProvider");
    const out = await bedrockItemProvider.generateItem({
      assessment_id: "00000000-0000-0000-0000-000000000001",
      item_type: "multiple_choice_single",
      prompt: "ask about 2 + 2",
    });
    expect(callLog.length).toBe(1);
    expect(callLog[0]!.modelId).toBe("us.anthropic.claude-sonnet-4-6");
    expect(callLog[0]!.toolConfig).toMatchObject({
      toolChoice: { tool: { name: "emit_item" } },
    });
    expect(out.type).toBe("multiple_choice_single");
    if (out.type === "multiple_choice_single") {
      expect(out.correct_choice_ids).toEqual(["b"]);
      expect(out.choices.length).toBe(4);
      expect(out.correct_answer).toBeNull();
    }
  });

  test("normalizes a short_text item (string correct_answer, empty choices)", async () => {
    setNextResponse(
      itemResponse({
        type: "short_text",
        stem: "Capital of WA?",
        choices: [],
        correct_choice_ids: [],
        correct_answer: "Olympia",
      }),
    );
    const { bedrockItemProvider } = await import("../lib/ai/bedrockProvider");
    const out = await bedrockItemProvider.generateItem({
      assessment_id: "00000000-0000-0000-0000-000000000001",
      item_type: "short_text",
      prompt: "capital of WA",
    });
    expect(out.type).toBe("short_text");
    if (out.type === "short_text") {
      expect(out.correct_answer).toBe("Olympia");
      expect(out.choices).toEqual([]);
    }
  });

  test("tolerates a stringified choices array from the model", async () => {
    setNextResponse(
      itemResponse({
        type: "multiple_choice_single",
        stem: "Q",
        // Claude sometimes serializes a nested array as a JSON string.
        choices: JSON.stringify([
          { id: "a", text: "x" },
          { id: "b", text: "y" },
        ]),
        correct_choice_ids: ["a"],
      }),
    );
    const { bedrockItemProvider } = await import("../lib/ai/bedrockProvider");
    const out = await bedrockItemProvider.generateItem({
      assessment_id: "00000000-0000-0000-0000-000000000001",
      item_type: "multiple_choice_single",
      prompt: "Q",
    });
    if (out.type === "multiple_choice_single") {
      expect(out.choices).toEqual([
        { id: "a", text: "x" },
        { id: "b", text: "y" },
      ]);
    }
  });

  test("honors BEDROCK_ITEM_MODEL override + id reflects it", async () => {
    process.env.BEDROCK_ITEM_MODEL = "us.anthropic.claude-opus-4-8";
    setNextResponse(
      itemResponse({
        type: "short_text",
        stem: "Q",
        choices: [],
        correct_choice_ids: [],
        correct_answer: "A",
      }),
    );
    const { bedrockItemProvider } = await import("../lib/ai/bedrockProvider");
    expect(bedrockItemProvider.id).toBe("bedrock-us.anthropic.claude-opus-4-8");
    await bedrockItemProvider.generateItem({
      assessment_id: "00000000-0000-0000-0000-000000000001",
      item_type: "short_text",
      prompt: "Q",
    });
    expect(callLog[0]!.modelId).toBe("us.anthropic.claude-opus-4-8");
  });

  test("throws bedrock_returned_no_tool_use when the model emits no tool call", async () => {
    setNextResponse(textResponse("I cannot do that."));
    const { bedrockItemProvider } = await import("../lib/ai/bedrockProvider");
    await expect(
      bedrockItemProvider.generateItem({
        assessment_id: "00000000-0000-0000-0000-000000000001",
        item_type: "short_text",
        prompt: "Q",
      }),
    ).rejects.toThrow(/bedrock_returned_no_tool_use/);
  });

  test("wraps an AWS service error as bedrock_api_error_<status>", async () => {
    setNextError(new FakeAwsError("AccessDeniedException", 403, "not authorized"));
    const { bedrockItemProvider } = await import("../lib/ai/bedrockProvider");
    await expect(
      bedrockItemProvider.generateItem({
        assessment_id: "00000000-0000-0000-0000-000000000001",
        item_type: "short_text",
        prompt: "Q",
      }),
    ).rejects.toThrow(/bedrock_api_error_403/);
  });
});

describe("bedrockMathTranslator (Converse text)", () => {
  test("defaults to the us. Haiku 4.5 profile and returns LaTeX", async () => {
    setNextResponse(textResponse("\\frac{1}{2}+\\frac{1}{3}"));
    const { bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/bedrockProvider"
    );
    const out = await bedrockMathTranslator.translate({
      prompt: "one half plus one third",
      display_mode: "inline",
    });
    expect(callLog.length).toBe(1);
    expect(callLog[0]!.modelId).toBe(
      "us.anthropic.claude-haiku-4-5-20251001-v1:0",
    );
    expect(out.latex).toBe("\\frac{1}{2}+\\frac{1}{3}");
  });

  test("strips outer $...$ wrappers if the model adds them", async () => {
    setNextResponse(textResponse("$x^2 + 1$"));
    const { bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/bedrockProvider"
    );
    const out = await bedrockMathTranslator.translate({
      prompt: "x squared plus one",
      display_mode: "inline",
    });
    expect(out.latex).toBe("x^2 + 1");
  });

  test("strips ```latex fences if the model wraps the response", async () => {
    setNextResponse(textResponse("```latex\n\\sqrt{2}\n```"));
    const { bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/bedrockProvider"
    );
    const out = await bedrockMathTranslator.translate({
      prompt: "square root of two",
      display_mode: "inline",
    });
    expect(out.latex).toBe("\\sqrt{2}");
  });

  test("rejects empty model output", async () => {
    setNextResponse(textResponse("   "));
    const { bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/bedrockProvider"
    );
    await expect(
      bedrockMathTranslator.translate({ prompt: "Q", display_mode: "inline" }),
    ).rejects.toThrow(/bedrock_returned_empty_latex/);
  });

  test("honors BEDROCK_MATH_MODEL override + id reflects it", async () => {
    process.env.BEDROCK_MATH_MODEL = "us.anthropic.claude-sonnet-4-6";
    setNextResponse(textResponse("x"));
    const { bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/bedrockProvider"
    );
    expect(bedrockMathTranslator.id).toBe("bedrock-us.anthropic.claude-sonnet-4-6");
    await bedrockMathTranslator.translate({ prompt: "x", display_mode: "inline" });
    expect(callLog[0]!.modelId).toBe("us.anthropic.claude-sonnet-4-6");
  });

  test("wraps an AWS service error as bedrock_api_error_<status>", async () => {
    setNextError(new FakeAwsError("ThrottlingException", 429, "slow down"));
    const { bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/bedrockProvider"
    );
    await expect(
      bedrockMathTranslator.translate({ prompt: "Q", display_mode: "inline" }),
    ).rejects.toThrow(/bedrock_api_error_429/);
  });
});

// Slice 45 (ADR 0015): the PDF extractor's two request shapes. First unit
// coverage for bedrockPdfExtractor — the live path is scripts/bedrock-smoke.ts.
describe("bedrockPdfExtractor (text path vs scanned/document path)", () => {
  test("text path: extracted-text prompt, single text block, parses JSON array", async () => {
    setNextResponse(textResponse('[{"type":"essay","stem":"Q"}]'));
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    const out = await bedrockPdfExtractor.extract({
      text: "Some extracted test text",
      page_count: 1,
    });
    expect(out.candidates).toEqual([{ type: "essay", stem: "Q" }]);
    expect(callLog[0]!.modelId).toBe("us.anthropic.claude-sonnet-4-6");
    const msg = callLog[0]!.messages as Array<{
      content: Array<Record<string, unknown>>;
    }>;
    expect(msg[0]!.content).toHaveLength(1);
    expect(String(msg[0]!.content[0]!.text)).toContain("<test_document>");
    expect(String(msg[0]!.content[0]!.text)).toContain("Some extracted test text");
  });

  test("scanned path: document block + OCR prompt, tolerates fenced JSON", async () => {
    setNextResponse(textResponse("```json\n[]\n```"));
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    const bytes = new TextEncoder().encode("%PDF fake scan");
    const out = await bedrockPdfExtractor.extract({
      text: "",
      page_count: 2,
      scanned_pdf: bytes,
      file_name: "scan_v1.pdf",
    });
    expect(out.candidates).toEqual([]);
    const msg = callLog[0]!.messages as Array<{
      content: Array<{ document?: { format: string; name: string; source: { bytes: Uint8Array } }; text?: string }>;
    }>;
    expect(msg[0]!.content).toHaveLength(2);
    expect(msg[0]!.content[0]!.document).toMatchObject({
      format: "pdf",
      name: "scan v1 pdf", // sanitized by the wrapper
    });
    expect(msg[0]!.content[0]!.document!.source.bytes).toEqual(bytes);
    expect(msg[0]!.content[1]!.text).toContain("scanned images");
  });

  test("honors BEDROCK_PDF_EXTRACT_MODEL override + id reflects it", async () => {
    process.env.BEDROCK_PDF_EXTRACT_MODEL = "us.anthropic.claude-opus-4-8";
    setNextResponse(textResponse("[]"));
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    expect(bedrockPdfExtractor.id).toBe("bedrock-us.anthropic.claude-opus-4-8");
    await bedrockPdfExtractor.extract({ text: "T", page_count: 1 });
    expect(callLog[0]!.modelId).toBe("us.anthropic.claude-opus-4-8");
    delete process.env.BEDROCK_PDF_EXTRACT_MODEL;
  });

  // Slice 0 of the import fixes (2026-10-25): Sonnet 4.6 keeps temperature 0;
  // a Claude 5-generation model gets effort "low" and no temperature, which it
  // would reject.
  test("Sonnet 4.6 sends temperature 0 and no effort", async () => {
    setNextResponse(textResponse("[]"));
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    await bedrockPdfExtractor.extract({ text: "T", page_count: 1 });
    const input = callLog[0]!.input;
    expect(input.inferenceConfig).toEqual({ maxTokens: 16000, temperature: 0 });
    expect(input.additionalModelRequestFields).toBeUndefined();
  });

  test("Sonnet 5.5 sends effort low and no temperature", async () => {
    process.env.BEDROCK_PDF_EXTRACT_MODEL = "us.anthropic.claude-sonnet-5-5";
    setNextResponse({
      output: {
        message: {
          // A thinking model's reasoning block comes before the answer text.
          content: [{} as { text?: string }, { text: '[{"type":"essay","stem":"Q"}]' }],
        },
      },
    });
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    const out = await bedrockPdfExtractor.extract({ text: "T", page_count: 1 });
    expect(out.candidates).toEqual([{ type: "essay", stem: "Q" }]);
    const input = callLog[0]!.input;
    expect(input.inferenceConfig).toEqual({ maxTokens: 16000 });
    expect(input.additionalModelRequestFields).toEqual({ output_config: { effort: "low" } });
    delete process.env.BEDROCK_PDF_EXTRACT_MODEL;
  });

  // PDF-import slice 3: page images go before the text on the text path;
  // the scanned path sends the whole PDF and never images.
  test("page images ride before the text; never with a scanned PDF", async () => {
    setNextResponse(textResponse("[]"));
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    const a = new Uint8Array([1]);
    const b = new Uint8Array([2]);
    await bedrockPdfExtractor.extract({ text: "T", page_count: 2, page_images: [a, b] });
    const content = (callLog[0]!.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]!.content;
    expect(content.map((c) => Object.keys(c)[0])).toEqual(["image", "image", "text"]);
    expect(content[0]).toEqual({ image: { format: "png", source: { bytes: a } } });

    setNextResponse(textResponse("[]"));
    await bedrockPdfExtractor.extract({
      text: "",
      page_count: 1,
      scanned_pdf: new TextEncoder().encode("%PDF"),
      page_images: [a],
    });
    const scanned = (callLog[1]!.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]!.content;
    expect(scanned.map((c) => Object.keys(c)[0])).toEqual(["document", "text"]);
  });

  test("pdfExtractSampling picks by model generation", async () => {
    const { pdfExtractSampling } = await import("../lib/pdfImport/bedrockProvider");
    expect(pdfExtractSampling("us.anthropic.claude-sonnet-4-6")).toEqual({ temperature: 0 });
    expect(pdfExtractSampling("us.anthropic.claude-haiku-4-5-20251001-v1:0")).toEqual({ temperature: 0 });
    expect(pdfExtractSampling("us.anthropic.claude-sonnet-5-5")).toEqual({ effort: "low" });
    expect(pdfExtractSampling("us.anthropic.claude-opus-5-5")).toEqual({ effort: "low" });
  });

  test("BEDROCK_PDF_EXTRACT_EFFORT overrides the level; unknown values fall back to low", async () => {
    const { pdfExtractSampling } = await import("../lib/pdfImport/bedrockProvider");
    process.env.BEDROCK_PDF_EXTRACT_EFFORT = "medium";
    expect(pdfExtractSampling("us.anthropic.claude-sonnet-5-5")).toEqual({ effort: "medium" });
    // Sonnet 4.6 ignores it: no effort field there.
    expect(pdfExtractSampling("us.anthropic.claude-sonnet-4-6")).toEqual({ temperature: 0 });
    process.env.BEDROCK_PDF_EXTRACT_EFFORT = "extreme";
    expect(pdfExtractSampling("us.anthropic.claude-sonnet-5-5")).toEqual({ effort: "low" });
    delete process.env.BEDROCK_PDF_EXTRACT_EFFORT;
  });

  test.each(["refusal", "content_filtered"])(
    "a %s stop is a typed refusal, not invalid output",
    async (stopReason) => {
      setNextResponse({ ...textResponse("I can't help with that."), stopReason });
      const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
      const { PdfExtractError } = await import("../lib/pdfImport/extractCore");
      const err = await bedrockPdfExtractor
        .extract({ text: "T", page_count: 1 })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(PdfExtractError);
      expect((err as InstanceType<typeof PdfExtractError>).code).toBe("refused");
    },
  );

  // Review on #102: only PDF import opts in; every other surface still gets
  // a refusal's text back, as before.
  test("without the opt-in, a refusal's text is returned, not thrown", async () => {
    setNextResponse({ ...textResponse("I can't score this."), stopReason: "refusal" });
    const { converseTextWithMeta } = await import("../lib/ai/bedrockConverse");
    const out = await converseTextWithMeta({
      modelId: "us.anthropic.claude-sonnet-4-6",
      systemText: "s",
      userText: "u",
      maxTokens: 16,
      errPrefix: "essay",
      surface: "essay-score",
    });
    expect(out).toEqual({ text: "I can't score this.", stopReason: "refusal" });
  });

  test("non-JSON model output throws with the bedrock prefix", async () => {
    setNextResponse(textResponse("I found three questions in the document."));
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    await expect(
      bedrockPdfExtractor.extract({ text: "T", page_count: 1 }),
    ).rejects.toThrow(/valid JSON/);
  });
});

// Slice 43 (ADR 0015): document-block plumbing on converseText. Request
// construction only — the live transport is validated by scripts/bedrock-smoke.ts.
describe("converseText document block (ADR 0015)", () => {
  const baseOpts = {
    modelId: "us.anthropic.claude-sonnet-4-6",
    systemText: "sys",
    userText: "hello",
    maxTokens: 16,
    errPrefix: "bedrock",
    surface: "item-gen" as const,
  };

  test("no document → single text content block (existing shape unchanged)", async () => {
    setNextResponse(textResponse("ok"));
    const { converseText } = await import("../lib/ai/bedrockConverse");
    const out = await converseText(baseOpts);
    expect(out).toBe("ok");
    expect(callLog[0]!.messages).toEqual([
      { role: "user", content: [{ text: "hello" }] },
    ]);
  });

  test("document present → pdf document block precedes the text block", async () => {
    setNextResponse(textResponse("extracted"));
    const { converseText } = await import("../lib/ai/bedrockConverse");
    const bytes = new TextEncoder().encode("%PDF-1.4 fake");
    await converseText({ ...baseOpts, document: { bytes, name: "scan" } });
    expect(callLog[0]!.messages).toEqual([
      {
        role: "user",
        content: [
          { document: { format: "pdf", name: "scan", source: { bytes } } },
          { text: "hello" },
        ],
      },
    ]);
  });

  test("document name sanitized to Bedrock's allowed charset", async () => {
    setNextResponse(textResponse("x"));
    const { converseText } = await import("../lib/ai/bedrockConverse");
    const bytes = new Uint8Array([1]);
    // Periods and underscores are rejected by Bedrock; runs collapse to one space.
    await converseText({
      ...baseOpts,
      document: { bytes, name: "scan_v2.final.pdf" },
    });
    const msg = callLog[0]!.messages as Array<{
      content: Array<{ document?: { name?: string } }>;
    }>;
    expect(msg[0]!.content[0]!.document!.name).toBe("scan v2 final pdf");
  });

  test("name with no allowed chars falls back to 'document'", async () => {
    setNextResponse(textResponse("x"));
    const { converseText } = await import("../lib/ai/bedrockConverse");
    await converseText({
      ...baseOpts,
      document: { bytes: new Uint8Array([1]), name: "###" },
    });
    const msg = callLog[0]!.messages as Array<{
      content: Array<{ document?: { name?: string } }>;
    }>;
    expect(msg[0]!.content[0]!.document!.name).toBe("document");
  });
});

describe("provider selectors (bedrock)", () => {
  test("AI_PROVIDER=bedrock returns the bedrock item provider", async () => {
    process.env.AI_PROVIDER = "bedrock";
    const { getProvider, bedrockItemProvider } = await import(
      "../lib/ai/provider"
    );
    expect(getProvider()).toBe(bedrockItemProvider);
  });

  test("MATH_TRANSLATOR_PROVIDER=bedrock returns the bedrock translator", async () => {
    process.env.MATH_TRANSLATOR_PROVIDER = "bedrock";
    const { getMathTranslatorProvider, bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/provider"
    );
    expect(getMathTranslatorProvider()).toBe(bedrockMathTranslator);
  });
});

// Slice 29: real Bedrock guardrail provider (ApplyGuardrail). Shares this
// file's fake BedrockRuntimeClient + resolver so there is a single
// @aws-sdk/client-bedrock-runtime module mock in the suite (two files
// mocking the same module collide on the shared fake state).
describe("bedrockGuardrail.check (ApplyGuardrail)", () => {
  test("allow: action NONE → allow, no findings; sends INPUT + DRAFT", async () => {
    setNextResponse({ action: "NONE", assessments: [] });
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    const r = await bedrockGuardrail.check("safe text", {
      stage: "input",
      surface: "item-gen",
    });
    expect(r).toEqual({ action: "allow", findings: [] });
    expect(callLog.length).toBe(1);
    expect(callLog[0]!.input.guardrailIdentifier).toBe("gr-test-123");
    expect(callLog[0]!.input.guardrailVersion).toBe("DRAFT");
    expect(callLog[0]!.input.source).toBe("INPUT");
    expect(callLog[0]!.input.content).toEqual([
      { text: { text: "safe text" } },
    ]);
  });

  test("block: intervened with a content filter → mapped finding", async () => {
    setNextResponse({
      action: "GUARDRAIL_INTERVENED",
      assessments: [{ contentPolicy: { filters: [{ type: "VIOLENCE" }] } }],
    });
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    const r = await bedrockGuardrail.check("nasty text", {
      stage: "output",
      surface: "item-gen",
    });
    expect(r.action).toBe("block");
    expect(r.findings).toEqual([{ type: "content_filter", detail: "VIOLENCE" }]);
    expect(callLog[0]!.input.source).toBe("OUTPUT");
  });

  test("block: PII + denied topic + custom word all mapped", async () => {
    setNextResponse({
      action: "GUARDRAIL_INTERVENED",
      assessments: [
        { topicPolicy: { topics: [{ name: "Medical Advice" }] } },
        {
          sensitiveInformationPolicy: {
            piiEntities: [
              { match: "123-45-6789", type: "US_SOCIAL_SECURITY_NUMBER" },
            ],
          },
        },
        { wordPolicy: { customWords: [{ match: "banned" }] } },
      ],
    });
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    const r = await bedrockGuardrail.check("x", {
      stage: "input",
      surface: "math-translate",
    });
    expect(r.action).toBe("block");
    // B4: the PII finding carries the entity CATEGORY, never `match`. These
    // findings are persisted to guardrail_events and returned to the browser.
    //
    // Security sweep: `blocked_word` carries NO detail. customWords reports
    // only `match` (the literal checked text) with no category to substitute,
    // so emitting it would contradict the GuardrailFinding contract — a
    // district that denylists student names would have had them echoed back by
    // the filter meant to catch them.
    expect(r.findings).toEqual([
      { type: "denied_topic", detail: "Medical Advice" },
      { type: "pii", detail: "US_SOCIAL_SECURITY_NUMBER" },
      { type: "blocked_word" },
    ]);
    const serialized = JSON.stringify(r.findings);
    expect(serialized).not.toContain("123-45-6789");
    expect(serialized).not.toContain("banned");
  });

  test("a managed word list hit carries the list type, never the match (2026-11-06)", async () => {
    setNextResponse({
      action: "GUARDRAIL_INTERVENED",
      assessments: [
        { wordPolicy: { managedWordLists: [{ match: "Nazi", type: "PROFANITY", action: "BLOCKED" }] } },
      ],
    });
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    const r = await bedrockGuardrail.check("x", {
      stage: "output",
      surface: "essay-score",
    });
    expect(r).toEqual({
      action: "block",
      findings: [{ type: "managed_word", detail: "PROFANITY" }],
    });
    expect(JSON.stringify(r.findings)).not.toContain("Nazi");
  });

  test("block with no parseable assessment → fallback finding", async () => {
    setNextResponse({ action: "GUARDRAIL_INTERVENED", assessments: [] });
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    const r = await bedrockGuardrail.check("x", {
      stage: "input",
      surface: "item-gen",
    });
    expect(r).toEqual({
      action: "block",
      findings: [{ type: "guardrail_intervened" }],
    });
  });

  test("honors GUARDRAIL_VERSION override", async () => {
    process.env.GUARDRAIL_VERSION = "3";
    setNextResponse({ action: "NONE" });
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    await bedrockGuardrail.check("x", { stage: "input", surface: "item-gen" });
    expect(callLog[0]!.input.guardrailVersion).toBe("3");
  });

  test("missing GUARDRAIL_ID → clear error, no call", async () => {
    delete process.env.GUARDRAIL_ID;
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    await expect(
      bedrockGuardrail.check("x", { stage: "input", surface: "item-gen" }),
    ).rejects.toThrow(/GUARDRAIL_ID is not set/);
    expect(callLog.length).toBe(0);
  });

  test("wraps an AWS service error as bedrock_guardrail_api_error_<status>", async () => {
    setNextError(new FakeAwsError("AccessDeniedException", 403, "nope"));
    const { bedrockGuardrail } = await import(
      "../lib/safeguarding/bedrockGuardrail"
    );
    await expect(
      bedrockGuardrail.check("x", { stage: "input", surface: "item-gen" }),
    ).rejects.toThrow(/bedrock_guardrail_api_error_403/);
  });

  test("GUARDRAIL_PROVIDER=bedrock returns the bedrock guardrail", async () => {
    process.env.GUARDRAIL_PROVIDER = "bedrock";
    const { getGuardrailProvider, bedrockGuardrail } = await import(
      "../lib/safeguarding/provider"
    );
    expect(getGuardrailProvider()).toBe(bedrockGuardrail);
  });
});

// D-7 (docs/rubric-upload-design.md, slice 6): converseTextWithMeta and
// converseTool each emit one `ai_usage` line after a successful send.
// bedrockGuardrail.check is NOT covered here — ApplyGuardrail's `usage`
// field (GuardrailUsage: topic/content/word/PII policy UNIT COUNTS) carries
// no input/output token fields at all, so there is nothing token-shaped to
// log for that call; logAiUsage is wired only into the two Converse helpers.
describe("ai_usage log line (docs/rubric-upload-design.md D-7)", () => {
  beforeEach(() => {
    logLines.length = 0;
  });

  function lastAiUsageLine(): Record<string, unknown> | undefined {
    return [...logLines].reverse().find((l) => l.event === "ai_usage");
  }

  test("converseTool (item-gen via bedrockItemProvider): surface, model, usage, latency, owner_sub", async () => {
    setNextResponse({
      ...itemResponse({
        type: "short_text",
        stem: "Q",
        choices: [],
        correct_choice_ids: [],
        correct_answer: "A",
      }),
      usage: { inputTokens: 120, outputTokens: 40, totalTokens: 160 },
    });
    const { bedrockItemProvider } = await import("../lib/ai/bedrockProvider");
    await bedrockItemProvider.generateItem(
      {
        assessment_id: "00000000-0000-0000-0000-000000000001",
        item_type: "short_text",
        prompt: "Q",
      },
      "teacher-sub-1",
    );
    const line = lastAiUsageLine();
    expect(line).toMatchObject({
      level: "info",
      event: "ai_usage",
      surface: "item-gen",
      model: "us.anthropic.claude-sonnet-4-6",
      input_tokens: 120,
      output_tokens: 40,
      total_tokens: 160,
      owner_sub: "teacher-sub-1",
    });
    expect(typeof line!.latency_ms).toBe("number");
  });

  test("converseTextWithMeta (pdf-import via bedrockPdfExtractor): surface, usage; owner_sub omitted when not passed", async () => {
    setNextResponse({
      ...textResponse("[]"),
      usage: { inputTokens: 500, outputTokens: 10, totalTokens: 510 },
    });
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    await bedrockPdfExtractor.extract({ text: "T", page_count: 1 });
    const line = lastAiUsageLine();
    expect(line).toMatchObject({
      surface: "pdf-import",
      model: "us.anthropic.claude-sonnet-4-6",
      input_tokens: 500,
      output_tokens: 10,
      total_tokens: 510,
    });
    // No ownerSub was passed to extract() — the field must not appear at all
    // (dropped by lib/log.ts's `undefined` rule), not appear as null.
    expect(Object.prototype.hasOwnProperty.call(line!, "owner_sub")).toBe(false);
  });

  test("per-call timeout (2026-10-18): a hung call throws <prefix>_timeout", async () => {
    const { converseTextWithMeta } = await import("../lib/ai/bedrockConverse");
    const { ESSAY_SCORE_CALL_TIMEOUT_MS } = await import("../lib/ai/essayScorer/bedrockProvider");
    expect(ESSAY_SCORE_CALL_TIMEOUT_MS).toBe(60_000);
    // No timeoutMs → no signal, as before (question generation).
    setNextResponse(textResponse("ok"));
    await converseTextWithMeta({
      modelId: "m", systemText: "s", userText: "u", maxTokens: 10,
      errPrefix: "bedrock", surface: "pdf-import",
    });
    expect(callLog.at(-1)!.hasAbortSignal).toBe(false);
    // A call that never answers is given up on after timeoutMs.
    nextResolver = { kind: "hang" };
    const started = performance.now();
    await expect(
      converseTextWithMeta({
        modelId: "m", systemText: "s", userText: "u", maxTokens: 10,
        errPrefix: "bedrock", surface: "essay-score", timeoutMs: 50,
      }),
    ).rejects.toThrow("bedrock_timeout: no reply within 50 ms");
    expect(callLog.at(-1)!.hasAbortSignal).toBe(true);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  // Security scan group 8b: an import's call has both a time limit and the
  // signal that says the teacher left.
  test("PDF import: the caller's signal ends the call with its own reason, not as a timeout", async () => {
    const { bedrockPdfExtractor } = await import("../lib/pdfImport/bedrockProvider");
    nextResolver = { kind: "hang" };
    const leaving = new AbortController();
    const call = bedrockPdfExtractor.extract({ text: "T", page_count: 1 }, "t1", leaving.signal);
    setTimeout(() => leaving.abort(new Error("page closed")), 10);
    await expect(call).rejects.toThrow("page closed");
    // With no signal of its own the call still has the time limit.
    setNextResponse(textResponse("[]"));
    await bedrockPdfExtractor.extract({ text: "T", page_count: 1 });
    expect(callLog.at(-1)!.hasAbortSignal).toBe(true);
  });

  test("essay-score surface via bedrockEssayScorer, with owner_sub", async () => {
    setNextResponse({
      ...textResponse(
        JSON.stringify({
          criterion_scores: [
            { criterion_id: "c1", level_id: "l2", points: 2, rationale: "ok" },
          ],
          points: 2,
          max_points: 3,
          overall_rationale: "Solid.",
          confidence: 0.9,
        }),
      ),
      usage: { inputTokens: 900, outputTokens: 60, totalTokens: 960 },
    });
    const { bedrockEssayScorer } = await import("../lib/ai/essayScorer/bedrockProvider");
    await bedrockEssayScorer.scoreEssay(
      {
        stem: "Explain.",
        response_text: "Because.",
        rubric: {
          style: "analytic",
          criteria: [
            {
              id: "c1",
              name: "Clarity",
              levels: [
                { id: "l1", label: "Below", points: 0 },
                { id: "l2", label: "Meets", points: 2 },
                { id: "l3", label: "Exceeds", points: 3 },
              ],
            },
          ],
        },
      },
      "teacher-sub-2",
    );
    expect(callLog.at(-1)!.hasAbortSignal).toBe(true);
    const line = lastAiUsageLine();
    expect(line).toMatchObject({
      surface: "essay-score",
      input_tokens: 900,
      output_tokens: 60,
      total_tokens: 960,
      owner_sub: "teacher-sub-2",
    });
  });

  test("missing usage on the response logs nulls for every token field, never throws", async () => {
    setNextResponse(textResponse("x")); // no `usage` at all
    const { bedrockMathTranslator } = await import(
      "../lib/ai/mathTranslator/bedrockProvider"
    );
    const out = await bedrockMathTranslator.translate({
      prompt: "Q",
      display_mode: "inline",
    });
    expect(out.latex).toBe("x");
    const line = lastAiUsageLine();
    expect(line).toMatchObject({
      surface: "math-translate",
      input_tokens: null,
      output_tokens: null,
      total_tokens: null,
    });
  });

  test("rubric-extract surface via bedrockRubricExtractor", async () => {
    setNextResponse({
      ...textResponse('{"style":"holistic","criteria":[]}'),
      usage: { inputTokens: 300, outputTokens: 20, totalTokens: 320 },
    });
    const { bedrockRubricExtractor } = await import(
      "../lib/ai/rubricExtractor/bedrockProvider"
    );
    await bedrockRubricExtractor.extract({ text: "A rubric." });
    const line = lastAiUsageLine();
    expect(line).toMatchObject({
      surface: "rubric-extract",
      input_tokens: 300,
      output_tokens: 20,
      total_tokens: 320,
    });
  });
});

// 2026-10-09 alarm: one essay reply in ~25 was unreadable (stop reason
// end_turn) and the teacher's own retry scored it. The scorer now tries once
// more on an unreadable reply, and logs the reply's shape — never its text.
describe("bedrockEssayScorer: one retry on an unreadable or rubric-mismatched reply", () => {
  const rubric = {
    style: "analytic" as const,
    criteria: [
      {
        id: "c1",
        name: "Clarity",
        levels: [
          { id: "l1", label: "Below", points: 0 },
          { id: "l2", label: "Meets", points: 2 },
        ],
      },
    ],
  };
  const good = JSON.stringify({
    criterion_scores: [{ criterion_id: "c1", level_id: "l2", points: 2, rationale: "ok" }],
    points: 2,
    max_points: 2,
    overall_rationale: "Solid.",
    confidence: 0.9,
  });
  // Unreadable, and carrying a phrase from the essay that must never be logged.
  const garbled = '{"criterion_scores": [{"rationale": "quotes SECRET-ESSAY-PHRASE"';

  beforeEach(() => {
    logLines.length = 0;
    callLog.length = 0;
  });
  afterEach(() => {
    nextResolver = null;
    queuedResolvers = [];
  });

  async function score() {
    const { bedrockEssayScorer } = await import("../lib/ai/essayScorer/bedrockProvider");
    return bedrockEssayScorer.scoreEssay({ stem: "Explain.", response_text: "Because.", rubric });
  }
  const unparsedLines = () => logLines.filter((l) => l.event === "essay_score_reply_unparsed");

  test("unreadable then readable: scores on the second call, one warn line with the shape only", async () => {
    setResponses(
      { ...textResponse(garbled), stopReason: "end_turn" },
      { ...textResponse(good), stopReason: "end_turn" },
    );
    const result = await score();
    expect(result.points).toBe(2);
    expect(callLog.length).toBe(2);
    const lines = unparsedLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "warn",
      attempt: 1,
      stop_reason: "end_turn",
      retrying: true,
      reply_chars: garbled.length,
      fenced: false,
      chars_before_first_brace: 0,
      chars_after_last_brace: null,
      open_braces: 2,
      close_braces: 0,
    });
    expect(JSON.stringify(logLines)).not.toContain("SECRET-ESSAY-PHRASE");
  });

  test("unreadable twice: reported after 2 attempts", async () => {
    setResponses(
      { ...textResponse(garbled), stopReason: "end_turn" },
      { ...textResponse(garbled), stopReason: "end_turn" },
    );
    await expect(score()).rejects.toThrow(
      "bedrock: model did not return valid JSON (stopReason end_turn, after 2 attempts)",
    );
    expect(callLog.length).toBe(2);
    expect(unparsedLines().map((l) => [l.attempt, l.retrying])).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  test("cut off at max_tokens: no retry", async () => {
    setResponses({ ...textResponse(garbled), stopReason: "max_tokens" });
    await expect(score()).rejects.toThrow(
      "bedrock: model did not return valid JSON (stopReason max_tokens)",
    );
    expect(callLog.length).toBe(1);
  });

  test("readable but the wrong shape: no retry", async () => {
    setResponses({ ...textResponse('{"points": "two"}'), stopReason: "end_turn" });
    await expect(score()).rejects.toThrow("model JSON failed validation");
    expect(callLog.length).toBe(1);
    expect(unparsedLines()[0]).toMatchObject({ retrying: false });
  });

  // 2026-10-13 alarm: a valid level with points that disagree with it.
  const mismatched = JSON.stringify({
    criterion_scores: [{ criterion_id: "c1", level_id: "l2", points: 1, rationale: "SECRET-ESSAY-PHRASE" }],
    points: 1,
    max_points: 2,
    overall_rationale: "Mixed.",
    confidence: 0.6,
  });
  const mismatchLines = () => logLines.filter((l) => l.event === "essay_score_rubric_mismatch");

  test("level and points disagree, then a valid reply: scores on the second call", async () => {
    setResponses(
      { ...textResponse(mismatched), stopReason: "end_turn" },
      { ...textResponse(good), stopReason: "end_turn" },
    );
    const result = await score();
    expect(result.points).toBe(2);
    expect(callLog.length).toBe(2);
    expect(mismatchLines()).toHaveLength(1);
    expect(mismatchLines()[0]).toMatchObject({ level: "warn", attempt: 1, retrying: true });
    expect(JSON.stringify(logLines)).not.toContain("SECRET-ESSAY-PHRASE");
  });

  test("level and points disagree twice: reported after 2 attempts", async () => {
    setResponses(
      { ...textResponse(mismatched), stopReason: "end_turn" },
      { ...textResponse(mismatched), stopReason: "end_turn" },
    );
    await expect(score()).rejects.toThrow(/model score failed rubric bounds: .* \(after 2 attempts\)$/);
    expect(callLog.length).toBe(2);
    expect(mismatchLines().map((l) => [l.attempt, l.retrying])).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  test("unreadable, then a mismatch: the shared budget stops at two calls", async () => {
    setResponses(
      { ...textResponse(garbled), stopReason: "end_turn" },
      { ...textResponse(mismatched), stopReason: "end_turn" },
    );
    await expect(score()).rejects.toThrow("(after 2 attempts)");
    expect(callLog.length).toBe(2);
  });

  test("AI short answer (2026-10-27): kind picks the system prompt and the user-prompt header", async () => {
    const { bedrockEssayScorer } = await import("../lib/ai/essayScorer/bedrockProvider");
    const { ESSAY_SCORE_SYSTEM_PROMPT, SHORT_ANSWER_SCORE_SYSTEM_PROMPT } = await import(
      "../lib/ai/essayScorer/scoreCore"
    );
    const sent = () => JSON.stringify(callLog.at(-1));
    setResponses({ ...textResponse(good), stopReason: "end_turn" });
    await bedrockEssayScorer.scoreEssay({
      stem: "Define birth rate.",
      response_text: "Births per 1000.",
      rubric,
      kind: "short_answer",
    });
    expect(sent()).toContain(SHORT_ANSWER_SCORE_SYSTEM_PROMPT.slice(0, 60));
    expect(sent()).toContain("SHORT-ANSWER QUESTION:");
    setResponses({ ...textResponse(good), stopReason: "end_turn" });
    await score();
    expect(sent()).toContain(ESSAY_SCORE_SYSTEM_PROMPT.slice(0, 60));
    expect(sent()).toContain("ESSAY PROMPT:");
  });
});
