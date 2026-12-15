import Foundation

/// Escapes text destined for HTML *markup* the client assembles in Swift.
///
/// Item content does NOT come through here — the page builds item DOM with
/// `createElement` / `textContent`, which is escape-free by construction and
/// stays that way (see PageShell's notes). This is for the handful of values the
/// Swift side interpolates into the document itself, `<title>` chiefly among
/// them, where a raw `<` really would open a tag.
public enum HTMLEscape {
    public static func text(_ input: String) -> String {
        // Per Unicode scalar, not per Character (see `JSONEmbedding`): a
        // grapheme cluster that contains "<" does not equal "<".
        var out = String.UnicodeScalarView()
        for scalar in input.unicodeScalars {
            switch scalar {
            case "&": out.append(contentsOf: "&amp;".unicodeScalars)
            case "<": out.append(contentsOf: "&lt;".unicodeScalars)
            case ">": out.append(contentsOf: "&gt;".unicodeScalars)
            case "\"": out.append(contentsOf: "&quot;".unicodeScalars)
            case "'": out.append(contentsOf: "&#39;".unicodeScalars)
            default: out.append(scalar)
            }
        }
        return String(out)
    }
}
