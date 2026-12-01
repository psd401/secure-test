import XCTest
@testable import SecureTestCore

/// CBA page flow (P-1): the test-level "Before you begin" text. Paged mode
/// opens on it as its own page ("Start" in the strip, no answered mark, Next
/// goes to question 1); scroll mode shows it above the first question. It
/// is rendered as a stem — bold, italics, line breaks, math, read-aloud.
final class RendererInstructionsPageTests: XCTestCase {
    private static let text = "Read **both** sources first.\nYou may use _your notes_. $x^2$"

    private func bundle(paged: Bool = true, instructions: String? = text) -> String {
        let field = instructions.map { #""instructions":\#(Self.json($0)),"# } ?? ""
        return """
        {"test_id":"t","title":"Instructions",\(paged ? #""layout":"paged","# : "")\(field)
         "items":[
          {"type":"short_text","id":"q1","stem":"First question"},
          {"type":"short_text","id":"q2","stem":"Second question"}
         ]}
        """
    }

    private static func json(_ s: String) -> String {
        let data = try! JSONSerialization.data(withJSONObject: [s])
        let text = String(data: data, encoding: .utf8)!
        return String(text.dropFirst().dropLast())
    }

    private func labels(_ h: RendererHarness) throws -> String? {
        try h.string("__all('.page').map(function (p) { return __first('.page-label', p).textContent; }).join(' | ')")
    }

    private func shorts(_ h: RendererHarness) throws -> String? {
        try h.string("__all('button', __first('.pager-strip')).map(function (b) { return b.textContent; }).join(',')")
    }

    func testPagedOpensOnTheInstructionsPage() throws {
        let h = try RendererHarness(bundleJSON: bundle())
        XCTAssertEqual(
            try labels(h),
            "Before you begin | Question 1 of 2 | Question 2 of 2 | Review and hand in"
        )
        XCTAssertEqual(try h.string("__all('.page')[0].getAttribute('data-kind')"), "intro")
        XCTAssertEqual(try shorts(h), "Start,1,2,Review")
        // Shown first; Previous is off; the page holds no question.
        XCTAssertEqual(try h.string("__first('.pager-current').textContent"), "Before you begin")
        XCTAssertEqual(
            try h.string("__all('.page').map(function (p) { return p.getAttribute('hidden') === null ? 'v' : 'h'; }).join('')"),
            "vhhh"
        )
        XCTAssertTrue(try h.bool("__first('.pager-prev').disabled"))
        XCTAssertEqual(try h.int("__count('.item', __all('.page')[0])"), 0)
        XCTAssertEqual(try h.int("__count('.instructions', __all('.page')[0])"), 1)
        // No answered mark on its strip entry; it is named for VoiceOver.
        let start = "__all('button', __first('.pager-strip'))[0]"
        XCTAssertEqual(try h.string("\(start).className"), "")
        XCTAssertEqual(try h.string("\(start).getAttribute('aria-label')"), "Before you begin")
        XCTAssertEqual(try h.string("\(start).getAttribute('aria-current')"), "page")
        // The review list offers questions only.
        XCTAssertEqual(
            try h.string("__all('button', __first('.review-list')).map(function (b) { return b.textContent; }).join(',')"),
            "Question 1 \u{00b7} not answered,Question 2 \u{00b7} not answered"
        )
    }

    func testNextGoesToTheFirstQuestion() throws {
        let h = try RendererHarness(bundleJSON: bundle())
        try h.eval("__first('.pager-next').onclick()")
        XCTAssertEqual(try h.string("__first('.pager-current').textContent"), "Question 1 of 2")
        XCTAssertFalse(try h.bool("__first('.pager-prev').disabled"))
        try h.eval("__first('.pager-prev').onclick()")
        XCTAssertEqual(try h.string("__first('.pager-current').textContent"), "Before you begin")
    }

    func testNoInstructionsMeansNoPage() throws {
        for instructions in [nil, "", "  \n "] as [String?] {
            let h = try RendererHarness(bundleJSON: bundle(instructions: instructions))
            XCTAssertEqual(try labels(h), "Question 1 of 2 | Question 2 of 2 | Review and hand in")
            XCTAssertEqual(try shorts(h), "1,2,Review")
            XCTAssertEqual(try h.int("__count('.instructions')"), 0)
        }
        let scroll = try RendererHarness(bundleJSON: bundle(paged: false, instructions: nil))
        XCTAssertEqual(try scroll.int("__count('.instructions')"), 0)
    }

    func testScrollShowsASectionAboveTheFirstQuestion() throws {
        let h = try RendererHarness(bundleJSON: bundle(paged: false))
        XCTAssertEqual(try h.int("__count('.page')"), 0)
        XCTAssertEqual(try h.int("__count('.instructions')"), 1)
        XCTAssertEqual(try h.string("__first('.instructions-heading').textContent"), "Before you begin")
        XCTAssertEqual(
            try h.string("__first('.instructions').getAttribute('aria-labelledby')"),
            try h.string("__first('.instructions-heading').id")
        )
        // Before the first question in the tree.
        XCTAssertEqual(try h.string("__root.children[0].className"), "instructions")
        XCTAssertEqual(try h.string("__root.children[1].className"), "item")
        XCTAssertEqual(try h.int("__count('.item')"), 2)
    }

    func testTheTextIsRenderedAsAStem() throws {
        let h = try RendererHarness(bundleJSON: bundle())
        let body = "__first('.instructions-body')"
        XCTAssertTrue(try h.bool("\(body).className.split(' ').indexOf('stem') >= 0"))
        XCTAssertEqual(try h.int("__count('strong', \(body))"), 1)
        XCTAssertEqual(try h.string("__first('strong', \(body)).textContent"), "both")
        XCTAssertEqual(try h.int("__count('em', \(body))"), 1)
        XCTAssertEqual(try h.string("__first('em', \(body)).textContent"), "your notes")
        // The newline is kept (the .stem rule shows it); math stays for the math pass.
        XCTAssertEqual(
            try h.string("\(body).textContent"),
            "Read both sources first.\nYou may use your notes. $x^2$"
        )
    }

    func testReadAloudForItemsReachesTheInstructions() throws {
        let on = try RendererHarness(
            bundleJSON: bundle(), prelude: "var TTS_SCOPE = { items: true, stimuli: false };"
        )
        XCTAssertEqual(try on.int("__count('.tts-bar', __first('.instructions'))"), 1)
        let off = try RendererHarness(bundleJSON: bundle())
        XCTAssertEqual(try off.int("__count('.tts-bar', __first('.instructions'))"), 0)
    }
}
