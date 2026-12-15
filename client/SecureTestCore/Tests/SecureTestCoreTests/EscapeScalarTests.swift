import XCTest
@testable import SecureTestCore

/// Both escapers work per Unicode scalar: a "<" inside a larger grapheme
/// cluster (a prepended or a combining scalar) is still escaped.
final class EscapeScalarTests: XCTestCase {
    private let clusters = [
        "\u{0600}<", // prepended (Arabic number sign) before "<"
        "\u{0600}>",
        "<\u{0301}", // "<" with a combining acute accent
        "&\u{0301}",
        "\u{0600}</script\u{0600}>",
    ]

    func testScriptEmbeddingLeavesNoRawAngleOrAmpersand() {
        for input in clusters {
            let out = JSONEmbedding.escapeForScriptElement(input)
            XCTAssertFalse(out.unicodeScalars.contains("<"), "raw < in \(out.debugDescription)")
            XCTAssertFalse(out.unicodeScalars.contains(">"), "raw > in \(out.debugDescription)")
            XCTAssertFalse(out.unicodeScalars.contains("&"), "raw & in \(out.debugDescription)")
        }
    }

    func testScriptEmbeddingKeepsOtherScalars() {
        XCTAssertEqual(JSONEmbedding.escapeForScriptElement("\u{0600}<"), "\u{0600}\\u003c")
        XCTAssertEqual(JSONEmbedding.escapeForScriptElement("a\u{2028}b"), "a\\u2028b")
        XCTAssertEqual(JSONEmbedding.escapeForScriptElement("é ok"), "é ok")
    }

    func testHTMLEscapeLeavesNoRawMarkup() {
        for input in clusters + ["\u{0600}\"", "'\u{0301}"] {
            let out = HTMLEscape.text(input)
            for raw: Unicode.Scalar in ["<", ">", "\"", "'"] {
                XCTAssertFalse(out.unicodeScalars.contains(raw), "raw \(raw) in \(out.debugDescription)")
            }
        }
        XCTAssertEqual(HTMLEscape.text("\u{0600}<b>"), "\u{0600}&lt;b&gt;")
        XCTAssertEqual(HTMLEscape.text("Unit 3 & 4"), "Unit 3 &amp; 4")
    }
}
