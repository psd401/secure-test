import XCTest
@testable import SecureTestCore

/// CBA page flow: a question may start a new page inside its inline or
/// side_by_side set (`page_break_before`), every page of the set showing the
/// same stimulus and sources; and a set may show the student's own answers to
/// other questions of the test as extra, read-only source tabs
/// (`answer_sources`). Self-contained bundles, so the page arithmetic is
/// visible in the test.
final class RendererPageFlowTests: XCTestCase {
    /// Question 1 stands alone; questions 2–4 share set `s`, and question 4
    /// starts a new page unless `breakAt` says otherwise.
    private func bundle(
        layout: String = "side_by_side",
        paged: Bool = true,
        breakAt: Int? = 4,
        sources: String = #"[{"label":"Article","text":"The article."}]"#,
        stimulus: String = "The task.",
        answerSources: String = #"[{"item_id":"q1","label":"Your notes"},{"item_id":"q2","label":"Your plan"}]"#,
        q2Rich: Bool = false,
        saved: String? = nil
    ) -> String {
        func flag(_ n: Int) -> String { breakAt == n ? #","page_break_before":true"# : "" }
        let rich = q2Rich ? #","rich_text":true"# : ""
        return """
        {"test_id":"t","title":"Page flow",\(paged ? #""layout":"paged","# : "")
         "items":[
          {"type":"short_text","id":"q1","stem":"Jot down notes"\(flag(1))},
          {"type":"essay","id":"q2","stem":"Plan your answer"\(rich)\(flag(2))},
          {"type":"short_text","id":"q3","stem":"Name the claim"\(flag(3))},
          {"type":"essay","id":"q4","stem":"Write the final answer"\(flag(4))}
         ],
         \(saved.map { #""saved_responses":\#($0),"# } ?? "")
         "item_sets":[{"id":"s","stimulus":\(Self.json(stimulus)),"layout":"\(layout)",
           "sources":\(sources),"answer_sources":\(answerSources),"item_ids":["q2","q3","q4"]}]}
        """
    }

    private static func json(_ s: String) -> String {
        let data = try! JSONSerialization.data(withJSONObject: [s])
        let text = String(data: data, encoding: .utf8)!
        return String(text.dropFirst().dropLast())
    }

    private func harness(_ json: String, wide: Bool = true) throws -> RendererHarness {
        try RendererHarness(bundleJSON: json, prelude: "window.__forceWide = \(wide);")
    }

    private func labels(_ h: RendererHarness) throws -> String? {
        try h.string("__all('.page').map(function (p) { return __first('.page-label', p).textContent; }).join(' | ')")
    }

    private func shorts(_ h: RendererHarness) throws -> String? {
        try h.string("__all('button', __first('.pager-strip')).map(function (b) { return b.textContent; }).join(',')")
    }

    private func go(_ h: RendererHarness, page: Int) throws {
        try h.eval("__all('button', __first('.pager-strip'))[\(page)].onclick()")
    }

    /// Which pages hold the (single) source pane: "0100" style, one digit per page.
    private func paneOn(_ h: RendererHarness) throws -> String? {
        try h.string("__all('.page').map(function (p) { return String(__count('.source-pane', p)); }).join('')")
    }

    // MARK: - Page breaks

    func testABreakSplitsASideBySideSetIntoTwoSharedPages() throws {
        let h = try harness(bundle())
        XCTAssertEqual(
            try labels(h),
            "Question 1 of 4 | Questions 2\u{2013}3 of 4 | Question 4 of 4 | Review and hand in"
        )
        XCTAssertEqual(try shorts(h), "1,2\u{2013}3,4,Review")
        XCTAssertEqual(
            try h.string("__all('.page').map(function (p) { return p.getAttribute('data-kind'); }).join(',')"),
            "question,questions,questions,review"
        )
        // Each shared page is two columns with its own members on the right.
        for (page, items) in [(1, 2), (2, 1)] {
            let el = "__all('.page')[\(page)]"
            XCTAssertEqual(try h.int("__count('.side-by-side', \(el))"), 1)
            XCTAssertEqual(try h.int("__count('.item', __first('.side-questions', \(el)))"), items)
            XCTAssertEqual(try h.int("__count('.layout-toggle', \(el))"), 1)
        }
    }

    func testTheSameSourcePaneShowsOnEveryPageOfTheSet() throws {
        let h = try harness(bundle())
        XCTAssertEqual(try h.int("__count('.source-pane')"), 1, "one pane, never duplicated")
        try go(h, page: 1)
        XCTAssertEqual(try paneOn(h), "0100")
        XCTAssertEqual(try h.int("__count('.stimulus', __first('.side-source', __all('.page')[1]))"), 1)
        try h.eval("__first('.pager-next').onclick()")
        XCTAssertEqual(try h.string("__first('.pager-current').textContent"), "Question 4 of 4")
        XCTAssertEqual(try paneOn(h), "0010")
        XCTAssertEqual(try h.int("__count('.stimulus', __first('.side-source', __all('.page')[2]))"), 1)
        // The open source tab is kept across the turn: it is the same pane.
        try h.eval("__all('.source-tab')[1].onclick()")
        try h.eval("__first('.pager-prev').onclick()")
        XCTAssertEqual(try paneOn(h), "0100")
        XCTAssertEqual(try h.string("__all('.source-tab')[1].getAttribute('aria-selected')"), "true")
    }

    func testTheBesideAboveChoiceAgreesAcrossThePagesOfABrokenSet() throws {
        let h = try harness(bundle())
        try go(h, page: 1)
        try h.eval("__all('button', __all('.layout-toggle')[0])[1].onclick()")
        XCTAssertEqual(
            try h.string("__all('.side-by-side').map(function (s) { return s.className; }).join(',')"),
            "side-by-side stacked,side-by-side stacked"
        )
        XCTAssertEqual(try h.string("__all('button', __all('.layout-toggle')[1])[1].getAttribute('aria-pressed')"), "true")
    }

    func testABreakSplitsAnInlineSetAndItsStimulusTravels() throws {
        let h = try harness(bundle(layout: "inline"))
        XCTAssertEqual(
            try labels(h),
            "Question 1 of 4 | Questions 2\u{2013}3 of 4 | Question 4 of 4 | Review and hand in"
        )
        XCTAssertEqual(try h.int("__count('.side-by-side')"), 0)
        XCTAssertEqual(try h.int("__count('.stimulus')"), 1)
        try go(h, page: 1)
        XCTAssertEqual(try paneOn(h), "0100")
        XCTAssertEqual(try h.int("__count('.item', __all('.page')[1])"), 2)
        try go(h, page: 2)
        XCTAssertEqual(try paneOn(h), "0010")
        XCTAssertEqual(try h.int("__count('.item', __all('.page')[2])"), 1)
        // The stimulus sits above the question on its new page.
        XCTAssertEqual(try h.string("__all('.page')[2].children[1].className"), "passage-holder")
    }

    func testABreakOnEveryLaterMemberGivesAPagePerQuestionWithTheirOwnLabels() throws {
        // Breaks on questions 3 and 4: three pages for the set.
        let json = bundle(breakAt: 3).replacingOccurrences(
            of: #""stem":"Write the final answer""#,
            with: #""stem":"Write the final answer","page_break_before":true"#
        )
        let h = try harness(json)
        XCTAssertEqual(
            try labels(h),
            "Question 1 of 4 | Question 2 of 4 | Question 3 of 4 | Question 4 of 4 | Review and hand in"
        )
        XCTAssertEqual(try shorts(h), "1,2,3,4,Review")
    }

    func testAFlagOnTheFirstMemberOrOnAQuestionInNoSetDoesNothing() throws {
        for at in [1, 2] {
            let h = try harness(bundle(breakAt: at))
            XCTAssertEqual(
                try labels(h),
                "Question 1 of 4 | Questions 2\u{2013}4 of 4 | Review and hand in",
                "flag on question \(at)"
            )
        }
    }

    func testScrollModeIgnoresTheBreak() throws {
        let h = try harness(bundle(paged: false))
        XCTAssertEqual(try h.int("__count('.page')"), 0)
        XCTAssertEqual(try h.int("__count('.stimulus')"), 1)
        XCTAssertEqual(try h.int("__count('.item')"), 4)
    }

    func testTheNarrowFallbackIsUnchanged() throws {
        // side_by_side below the width threshold is own_page: a passage page
        // and a page per question already, so the break adds nothing.
        let h = try harness(bundle(), wide: false)
        XCTAssertEqual(
            try h.string("__all('.page').map(function (p) { return p.getAttribute('data-kind'); }).join(',')"),
            "question,passage,question,question,question,review"
        )
    }

    // MARK: - Answer sources

    func testAnswerSourcesAreTabsAfterTheContentSources() throws {
        let h = try harness(bundle())
        XCTAssertEqual(
            try h.string("__all('.source-tab').map(function (t) { return t.textContent; }).join(',')"),
            "Article,Your notes,Your plan"
        )
        XCTAssertEqual(try h.int("__count('.answer-source-body')"), 2)
        // The tab model is the content sources' own: one Tab stop, ids wired.
        XCTAssertEqual(
            try h.string("__all('.source-tab').map(function (t) { return t.getAttribute('tabindex'); }).join(',')"),
            "0,-1,-1"
        )
        XCTAssertEqual(
            try h.string("__all('.source-tab')[2].getAttribute('aria-controls')"),
            try h.string("__all('.source-panel')[2].getAttribute('id')")
        )
        try h.eval("__first('.source-tabs').onkeydown({ key: 'End', preventDefault: function () {} })")
        XCTAssertEqual(try h.string("document.activeElement.textContent"), "Your plan")
    }

    func testAnEmptyAnswerSaysNothingWrittenYet() throws {
        let h = try harness(bundle())
        try h.eval("__all('.source-tab')[1].onclick()")
        XCTAssertEqual(try h.string("__all('.answer-source-body')[0].textContent"), "Nothing written yet.")
        XCTAssertEqual(try h.int("__count('.answer-source-empty')"), 2)
    }

    func testTheTabShowsTextTypedOnAnotherPageWithoutASave() throws {
        let h = try harness(bundle())
        // Typed on page 1 — no change event, nothing posted.
        try h.eval("__first('input', __all('.page')[0]).value = 'Cars pollute <b>less</b>'")
        XCTAssertEqual(try h.postedMessages().count, 0)
        try go(h, page: 2)
        try h.eval("__all('.source-tab')[1].onclick()")
        let body = "__all('.answer-source-body')[0]"
        XCTAssertEqual(try h.string("\(body).textContent"), "Cars pollute <b>less</b>")
        XCTAssertEqual(try h.int("__count('b', \(body))"), 0, "inserted as text, never markup")
        XCTAssertEqual(try h.int("__count('.answer-source-empty', \(body))"), 0)
    }

    func testAnEssayAnswerKeepsItsParagraphsAndFollowsAPost() throws {
        let h = try harness(bundle())
        try go(h, page: 1)
        try h.eval("__all('.source-tab')[2].onclick()")
        try h.eval("var ta = __first('textarea', __all('.page')[1]); ta.value = 'First point.\\n\\nSecond point.'; ta.onchange();")
        let body = "__all('.answer-source-body')[1]"
        XCTAssertEqual(try h.int("__count('p', \(body))"), 2)
        XCTAssertEqual(try h.string("__all('p', \(body))[1].textContent"), "Second point.")
    }

    func testARichEssayIsReadAsText() throws {
        let h = try harness(bundle(
            q2Rich: true,
            saved: #"{"q2":{"type":"essay","text":"One\nTwo","html":"<p>One</p><p><b>Two</b></p>"}}"#
        ))
        try go(h, page: 2)
        try h.eval("__all('.source-tab')[2].onclick()")
        let body = "__all('.answer-source-body')[1]"
        XCTAssertEqual(try h.string("__all('p', \(body)).map(function (p) { return p.textContent; }).join('|')"), "One|Two")
        XCTAssertEqual(try h.int("__count('b', \(body))"), 0)
    }

    func testASetWhoseOnlySourcesAreAnswersStillGetsAPane() throws {
        let h = try harness(bundle(
            layout: "inline", breakAt: nil, sources: "[]", stimulus: "",
            answerSources: #"[{"item_id":"q1","label":"Your notes"}]"#
        ))
        XCTAssertEqual(try h.int("__count('.stimulus-group')"), 0, "not a page group")
        XCTAssertEqual(try h.int("__count('.source-pane')"), 1)
        XCTAssertEqual(try h.int("__count('.source-tabs')"), 0, "one source is a labelled panel")
        XCTAssertEqual(try h.string("__first('.source-label').textContent"), "Your notes")
        XCTAssertEqual(try h.string("__first('.answer-source-body').textContent"), "Nothing written yet.")
    }

    func testAnAnswerSourceNamingNoQuestionOfTheBundleIsDropped() throws {
        let h = try harness(bundle(answerSources: #"[{"item_id":"elsewhere","label":"Gone"},{"item_id":"q1","label":"Your notes"}]"#))
        XCTAssertEqual(
            try h.string("__all('.source-tab').map(function (t) { return t.textContent; }).join(',')"),
            "Article,Your notes"
        )
    }

    func testScrollModeFillsTheTabFromARestoredAnswer() throws {
        let h = try harness(bundle(paged: false, saved: #"{"q1":{"type":"short_text","text":"Saved notes"}}"#))
        XCTAssertEqual(try h.string("__all('.answer-source-body')[0].textContent"), "Saved notes")
    }
}
