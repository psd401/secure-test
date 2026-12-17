// Security scan group 8a: what a Word document may cost the server. One small
// file used to hold it for minutes or use up its memory; each test here builds
// one of those shapes and checks that it is refused or read quickly. Pure; no DB.
import { describe, expect, test } from "bun:test";
import { DocxReadError, DocxTooLargeError, readDocx, readZipEntries } from "../lib/docxImport/readDocx";
import {
  MAX_WORD_PARAGRAPHS,
  MAX_WORD_TEXT_CHARS,
  WordTooLargeError,
  parseNumbering,
  parseWordDocument,
  type WordParagraph,
} from "../lib/docxImport/document";
import { keyFiguresFromText } from "../lib/pdfImport/extractCore";
import { PdfExtractRequest } from "../lib/pdfImport/types";
import { buildZip, documentXml, makeDocx, para, run, table } from "./helpers/docx";

/** Far above what the work takes (a few ms, so a loaded CI runner passes), far
 * below what it used to (a minute or more at these sizes). */
const QUICK_MS = 5000;

function quickly<T>(work: () => T): T {
  const t = performance.now();
  const out = work();
  expect(performance.now() - t).toBeLessThan(QUICK_MS);
  return out;
}

const numbering = (level: string) =>
  `<w:numbering><w:abstractNum w:abstractNumId="0">${level}</w:abstractNum>` +
  `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
const listPara = (text: string, level = "0") =>
  `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(text)}</w:p>`;
const labelOf = (xml: string, num: string) =>
  (parseWordDocument(documentXml([xml]), num).blocks[0] as WordParagraph).label;

describe("bold and italic text", () => {
  test("a long run of spaces inside bold text is read quickly and kept", () => {
    const text = `a${" ".repeat(400_000)}b`;
    const doc = quickly(() => parseWordDocument(documentXml([para([run(text, { b: true })])])));
    expect(doc.text).toBe(`**${text}**`);
  });

  test("the markers land where the old pattern put them", () => {
    const old = (line: string) => {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(line)!;
      return m[2] === "" ? line : `${m[1]}**_${m[2]}_**${m[3]}`;
    };
    for (const line of ["", " ", "\t \t", "a", " a", "a ", "  a b  ", " a ", "﻿a ", "a​ ", "\ta\tb\t"]) {
      const doc = parseWordDocument(documentXml([para([run(line, { b: true, i: true })])]));
      expect(doc.text).toBe(old(line));
    }
  });
});

describe("list definitions", () => {
  test("a level outside Word's 0–8 gives no label and returns", () => {
    for (const level of ["-1", "-4000000", "-1e300", "-Infinity", "9", "1e300", "1.5", "x"]) {
      const num = numbering(`<w:lvl w:ilvl="${level}"><w:start w:val="5"/><w:lvlText w:val="%1."/></w:lvl>`);
      expect(parseNumbering(num).abstracts.get("0")!.size).toBe(0);
      expect(quickly(() => labelOf(listPara("Q", level), num))).toBeUndefined();
    }
  });

  test("a refused level does not change the level before it", () => {
    const num = numbering(
      `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:lvlText w:val="%1."/></w:lvl>` +
        `<w:lvl w:ilvl="-1"><w:start w:val="7"/><w:lvlText w:val="x"/></w:lvl>`,
    );
    expect(labelOf(listPara("Q"), num)).toBe("1.");
  });

  test("all nine levels still work", () => {
    const num = numbering(
      Array.from({ length: 9 }, (_, l) => `<w:lvl w:ilvl="${l}"><w:start w:val="${l + 1}"/><w:lvlText w:val="%${l + 1}."/></w:lvl>`).join(""),
    );
    for (let l = 0; l < 9; l++) expect(labelOf(listPara("Q", String(l)), num)).toBe(`${l + 1}.`);
  });

  test("start numbers stop at Word's own limit", () => {
    const letters = (start: string) =>
      labelOf(
        listPara("Q"),
        numbering(`<w:lvl w:ilvl="0"><w:start w:val="${start}"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1"/></w:lvl>`),
      )!;
    expect(letters("3")).toBe("c");
    expect(letters("13000000000").length).toBe(Math.floor(32_766 / 26) + 1);
    expect(letters("Infinity")).toBe("a");
    expect(letters("-5")).toBe("0");
    const override =
      `<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:lvlText w:val="%1"/></w:lvl></w:abstractNum>` +
      `<w:num w:numId="1"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1e12"/></w:lvlOverride></w:num></w:numbering>`;
    expect(labelOf(listPara("Q"), override)).toBe("32767");
  });

  test("label text is cut at 255 characters, and labels count toward the text limit", () => {
    const num = (text: string) => numbering(`<w:lvl w:ilvl="0"><w:lvlText w:val="${text}"/></w:lvl>`);
    expect(labelOf(listPara("Q"), num("x".repeat(2_000_000)))).toBe("x".repeat(255));
    const many = documentXml([listPara("Q").repeat(3000)]);
    expect(() => quickly(() => parseWordDocument(many, num("x".repeat(1000))))).toThrow(WordTooLargeError);
  });

  test("a numbering part of nothing but lists is refused", () => {
    const num = `<w:numbering>${"<w:num/>".repeat(100_000)}</w:numbering>`;
    expect(() => quickly(() => parseNumbering(num))).toThrow(WordTooLargeError);
  });
});

describe("document size", () => {
  test("the text limit is the extractor's own, counted while reading", () => {
    expect(PdfExtractRequest.safeParse({ text: "x".repeat(MAX_WORD_TEXT_CHARS), page_count: 1 }).success).toBe(true);
    expect(PdfExtractRequest.safeParse({ text: "x".repeat(MAX_WORD_TEXT_CHARS + 1), page_count: 1 }).success).toBe(false);
    expect(parseWordDocument(documentXml([para("x".repeat(MAX_WORD_TEXT_CHARS))])).text).toHaveLength(MAX_WORD_TEXT_CHARS);
    expect(() => parseWordDocument(documentXml([para("x".repeat(MAX_WORD_TEXT_CHARS + 1))]))).toThrow(WordTooLargeError);
  });

  test("paragraphs are counted, in the body and in tables", () => {
    const at = parseWordDocument(documentXml(["<w:p/>".repeat(MAX_WORD_PARAGRAPHS)]));
    expect(at.blocks).toHaveLength(MAX_WORD_PARAGRAPHS);
    expect(() => parseWordDocument(documentXml(["<w:p/>".repeat(MAX_WORD_PARAGRAPHS + 1)]))).toThrow(WordTooLargeError);
    const cells = table([["x", "y"]]).replace("<w:tcPr/>", "<w:p/>".repeat(MAX_WORD_PARAGRAPHS));
    expect(() => parseWordDocument(documentXml([cells]))).toThrow(WordTooLargeError);
  });

  test("empty rows, cells, tables and pictures are counted too", () => {
    for (const body of [
      `<w:tbl>${"<w:tr></w:tr>".repeat(300_000)}</w:tbl>`,
      `<w:tbl><w:tr>${"<w:tc></w:tc>".repeat(300_000)}</w:tr></w:tbl>`,
      "<w:tbl></w:tbl>".repeat(300_000),
      `<w:p>${"<w:drawing/>".repeat(300_000)}</w:p>`,
    ]) {
      expect(() => parseWordDocument(documentXml([body]))).toThrow(WordTooLargeError);
    }
  });

  test("the inflate limit covers the parts together", () => {
    const zip = buildZip({ a: "x".repeat(600), b: "y".repeat(600) });
    expect(readZipEntries(zip, ["a", "b"], 1200).size).toBe(2);
    expect(() => readZipEntries(zip, ["a", "b"], 1199)).toThrow(DocxTooLargeError);
    expect(() => readZipEntries(zip, ["a", "b"], 600)).toThrow(DocxTooLargeError);
    const stored = buildZip({ a: "x".repeat(600), b: "y".repeat(600) }, { stored: true });
    expect(readZipEntries(stored, ["a", "b"], 1200).size).toBe(2);
    expect(() => readZipEntries(stored, ["a", "b"], 1199)).toThrow(DocxTooLargeError);
  });

  test("readDocx tells a too-long document from a damaged one", () => {
    expect(() => readDocx(makeDocx(["<w:p/>".repeat(7_000_000)]))).toThrow(DocxTooLargeError);
    expect(() => readDocx(makeDocx(["<w:p/>".repeat(MAX_WORD_PARAGRAPHS + 1)]))).toThrow(DocxTooLargeError);
    let damaged: unknown;
    try {
      readDocx(makeDocx(["<!--"]));
    } catch (err) {
      damaged = err;
    }
    expect(damaged).toBeInstanceOf(DocxReadError);
    expect(damaged).not.toBeInstanceOf(DocxTooLargeError);
  });
});

describe("the answer-key cue above a figure", () => {
  test("a long run of spaces after the cue is tested quickly", () => {
    const text = `Answers vary${" ".repeat(400_000)}x\n[FIGURE 1]`;
    expect(quickly(() => keyFiguresFromText(text))).toEqual([]);
  });

  test("the cue still ends the line, with or without a stop and spaces, or takes a colon", () => {
    for (const cue of ["Answers vary", "Responses will vary.", "Responses may vary  . ", "Sample answer : 3x", "Answers vary!"]) {
      expect(keyFiguresFromText(`${cue}\n[FIGURE 1]`)).toEqual([1]);
    }
    for (const not of ["Answers will vary, but label each part.", "Explain. Answers may vary.", "Answers vary. Show work"]) {
      expect(keyFiguresFromText(`${not}\n[FIGURE 1]`)).toEqual([]);
    }
  });
});
