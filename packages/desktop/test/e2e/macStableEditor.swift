import AppKit
import ApplicationServices
import Carbon.HIToolbox
import PDFKit

struct TestFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

func waitFor<Value>(_ message: String, timeout: TimeInterval = 10, _ read: () -> Value?) throws -> Value {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
        if let value = read() { return value }
        RunLoop.current.run(until: Date().addingTimeInterval(0.05))
    }
    throw TestFailure(message: message)
}

func attribute(_ element: AXUIElement, _ name: CFString) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name, &result) == .success else { return nil }
    return result
}

func firstElement(_ root: AXUIElement, matching matches: (AXUIElement) -> Bool) -> AXUIElement? {
    if matches(root) { return root }
    let children = attribute(root, kAXChildrenAttribute as CFString) as? [AXUIElement] ?? []
    for child in children {
        if let element = firstElement(child, matching: matches) { return element }
    }
    return nil
}

func bounds(_ element: AXUIElement) -> CGRect? {
    guard let position = attribute(element, kAXPositionAttribute as CFString),
          let size = attribute(element, kAXSizeAttribute as CFString),
          CFGetTypeID(position) == AXValueGetTypeID(),
          CFGetTypeID(size) == AXValueGetTypeID() else {
        return nil
    }
    var point = CGPoint.zero
    var extent = CGSize.zero
    AXValueGetValue(position as! AXValue, .cgPoint, &point)
    AXValueGetValue(size as! AXValue, .cgSize, &extent)
    return CGRect(origin: point, size: extent)
}

func selectedTextRange(_ element: AXUIElement) -> CFRange? {
    guard let selected = attribute(element, kAXSelectedTextRangeAttribute as CFString),
          CFGetTypeID(selected) == AXValueGetTypeID() else { return nil }
    var range = CFRange()
    AXValueGetValue(selected as! AXValue, .cfRange, &range)
    return range
}

func click(_ element: AXUIElement, button: CGMouseButton = .left) throws {
    guard let frame = bounds(element), !frame.isEmpty else {
        throw TestFailure(message: "The target has no accessibility bounds")
    }
    click(at: CGPoint(x: frame.midX, y: frame.midY), button: button)
}

func click(at point: CGPoint, button: CGMouseButton = .left) {
    CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left)?
        .post(tap: .cghidEventTap)
    let types: [CGEventType] = button == .right ? [.rightMouseDown, .rightMouseUp] : [.leftMouseDown, .leftMouseUp]
    for type in types {
        let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: button)
        event?.flags = []
        event?.setIntegerValueField(.mouseEventClickState, value: 1)
        event?.post(tap: .cghidEventTap)
    }
}

func hover(_ element: AXUIElement) throws {
    guard let frame = bounds(element), !frame.isEmpty else {
        throw TestFailure(message: "The menu item has no accessibility bounds")
    }
    let point = CGPoint(x: frame.midX, y: frame.midY)
    CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left)?
        .post(tap: .cghidEventTap)
}

func press(_ code: Int, flags: CGEventFlags = [], text: String? = nil) {
    for keyDown in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(code), keyDown: keyDown)
        event?.flags = flags
        if let text, keyDown {
            Array(text.utf16).withUnsafeBufferPointer {
                event?.keyboardSetUnicodeString(stringLength: $0.count, unicodeString: $0.baseAddress)
            }
        }
        event?.post(tap: .cghidEventTap)
    }
}

func requireForeground(_ application: NSRunningApplication) throws {
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == application.processIdentifier else {
        throw TestFailure(message: "The isolated MyMark window lost focus")
    }
}

func editorText(_ element: AXUIElement) -> String? {
    guard attribute(element, kAXRoleAttribute as CFString) as? String == "AXTextArea" else { return nil }
    return (attribute(element, kAXValueAttribute as CFString) as? String ?? "")
        .trimmingCharacters(in: CharacterSet.newlines.union(CharacterSet(charactersIn: "\u{200B}\u{FEFF}")))
}

func findText(_ app: AXUIElement, _ value: String) -> AXUIElement? {
    firstElement(app) { editorText($0) == value }
}

func waitForText(_ app: AXUIElement, _ value: String) throws -> AXUIElement {
    try waitFor("Missing editor text \(String(reflecting: value))") { findText(app, value) }
}

func clickText(_ app: AXUIElement, _ value: String, column: Int? = nil) throws {
    let element = try waitForText(app, value)
    guard let column else {
        try click(element)
        return
    }
    let endOfText = column == value.utf16.count
    var character = CFRange(location: endOfText ? column - 1 : column, length: 1)
    var rectangle: CFTypeRef?
    let range = AXValueCreate(.cfRange, &character)!
    let status = AXUIElementCopyParameterizedAttributeValue(
        element, kAXBoundsForRangeParameterizedAttribute as CFString, range, &rectangle
    )
    guard status == .success, let rectangle, CFGetTypeID(rectangle) == AXValueGetTypeID() else {
        throw TestFailure(message: "Could not locate offset \(column) in \(String(reflecting: value))")
    }
    var frame = CGRect.zero
    AXValueGetValue(rectangle as! AXValue, .cgRect, &frame)
    let inset = min(1, frame.width / 4)
    click(at: CGPoint(x: endOfText ? frame.maxX - inset : frame.minX + inset, y: frame.midY))
}

func expectCaret(_ app: AXUIElement, _ value: String, column: Int) throws {
    let element = try waitForText(app, value)
    var lastRange: CFRange?
    do {
        _ = try waitFor("The caret did not reach the requested offset") {
            guard let range = selectedTextRange(element) else { return nil as Bool? }
            lastRange = range
            return range.location == column && range.length == 0 ? true : nil
        }
    } catch {
        throw TestFailure(message: "The caret did not reach offset \(column) in \(String(reflecting: value)), found \(String(describing: lastRange))")
    }
}

func placeDocumentCaret(_ app: AXUIElement, in text: String, offset: Int) throws {
    let document = try waitFor("The editor's accessibility text did not contain \(String(reflecting: text))") {
        firstElement(app) { element in
            attribute(element, kAXTitleAttribute as CFString) as? String == "文档"
                && editorText(element)?.contains(text) == true
        }
    }
    guard let value = attribute(document, kAXValueAttribute as CFString) as? String else {
        throw TestFailure(message: "The editor's accessibility text disappeared")
    }
    let fragment = (value as NSString).range(of: text)
    guard fragment.location != NSNotFound, offset >= 0, offset <= fragment.length else {
        throw TestFailure(message: "Invalid caret offset in \(String(reflecting: text))")
    }
    var caret = CFRange(location: fragment.location + offset, length: 0)
    let range = AXValueCreate(.cfRange, &caret)!
    if attribute(document, kAXFocusedAttribute as CFString) as? Bool != true {
        AXUIElementSetAttributeValue(document, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    }
    let status = AXUIElementSetAttributeValue(document, kAXSelectedTextRangeAttribute as CFString, range)
    guard status == .success else {
        throw TestFailure(message: "Could not set the editor's accessibility selection in \(String(reflecting: text))")
    }
    _ = try waitFor("The editor's accessibility caret did not reach \(String(reflecting: text))") {
        guard let actual = selectedTextRange(document) else { return nil as Bool? }
        return actual.location == caret.location && actual.length == 0 ? true : nil
    }
}

func expectTextOrder(_ app: AXUIElement, _ values: [String], after action: String) throws {
    _ = try waitFor("After \(action), editor blocks did not appear in order: \(values)") {
        let positions = values.compactMap { findText(app, $0).flatMap(bounds)?.midY }
        guard positions.count == values.count,
              zip(positions, positions.dropFirst()).allSatisfy({ $0.0 < $0.1 }) else { return nil as Bool? }
        return true
    }
}

func expectTable(_ app: AXUIElement, _ expected: [[String]]) throws {
    var actual: [[String]] = []
    do {
        _ = try waitFor("Table contents did not change") {
            guard let table = firstElement(app, matching: {
                attribute($0, kAXRoleAttribute as CFString) as? String == "AXTable"
            }), let rows = attribute(table, kAXRowsAttribute as CFString) as? [AXUIElement] else {
                return nil as Bool?
            }
            actual = rows.map { row in
                let cells = attribute(row, kAXChildrenAttribute as CFString) as? [AXUIElement] ?? []
                return cells.filter { attribute($0, kAXRoleAttribute as CFString) as? String == "AXCell" }
                    .map { cell in firstElement(cell) { editorText($0) != nil }.flatMap(editorText) ?? "" }
            }
            return actual == expected ? true : nil
        }
    } catch {
        throw TestFailure(message: "Expected table \(expected), found \(actual)")
    }
}

func moveBlocks(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    try requireForeground(application)
    try placeDocumentCaret(app, in: "Conclusion", offset: 3)
    press(kVK_DownArrow, flags: .maskAlternate)
    try expectTextOrder(app, ["Background", "Plan", "Conclusion"], after: "moving down")
    press(kVK_ANSI_Z, flags: .maskCommand)
    try expectTextOrder(app, ["Background", "Conclusion", "Plan"], after: "undoing the move")
    try placeDocumentCaret(app, in: "Conclusion", offset: 3)
    press(kVK_DownArrow, flags: .maskAlternate)
    try expectTextOrder(app, ["Background", "Plan", "Conclusion"], after: "moving down again")
    press(kVK_ANSI_1, text: "!")
    _ = try waitForText(app, "Con!clusion")

    try placeDocumentCaret(app, in: "Ship", offset: 2)
    press(kVK_UpArrow, flags: .maskAlternate)
    try expectTextOrder(app, ["Ship", "Print label", "Order"], after: "moving the list item up")

    try clickText(app, "Apple", column: 2)
    try expectCaret(app, "Apple", column: 2)
    press(kVK_UpArrow, flags: .maskAlternate)
    try expectTable(app, [["Name", "Count"], ["Apple", "5"], ["Pear", "3"]])
}

func chooseTableContextAction(_ app: AXUIElement, _ action: String, inCell value: String) throws {
    func menuItem(_ label: String) -> AXUIElement? {
        guard let window = (attribute(app, kAXWindowsAttribute as CFString) as? [AXUIElement])?.first else {
            return nil
        }
        return firstElement(window) { element in
            guard attribute(element, kAXRoleAttribute as CFString) as? String == "AXMenuItem" else { return false }
            let labels = [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXHelpAttribute]
            return labels.contains { attribute(element, $0 as CFString) as? String == label }
        }
    }

    let cell = try waitForText(app, value)
    try click(cell, button: .right)
    let tableMenu = try waitFor("The table context menu did not open") { menuItem("表格") }
    try hover(tableMenu)
    let item = try waitFor("The table action \(action) did not appear") { menuItem(action) }
    try click(item)
}

func useTableCommands(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    let header = ["Name", "Count"]
    let pear = ["Pear", "3"]
    let apple = ["Apple", "5"]
    let original = [header, pear, apple]
    let modifiers: CGEventFlags = [.maskCommand, .maskAlternate, .maskShift]
    try requireForeground(application)

    // Verify the cleared cells and undo so the user's clipboard stays intact.
    try clickText(app, "Pear")
    press(kVK_ANSI_E, flags: modifiers)
    RunLoop.current.run(until: Date().addingTimeInterval(0.15))
    press(kVK_Delete)
    try expectTable(app, [header, ["", "3"], apple])
    press(kVK_ANSI_Z, flags: .maskCommand)
    try expectTable(app, original)

    try clickText(app, "Pear")
    press(kVK_ANSI_R, flags: modifiers)
    RunLoop.current.run(until: Date().addingTimeInterval(0.15))
    press(kVK_Delete)
    try expectTable(app, [header, ["", ""], apple])
    press(kVK_ANSI_Z, flags: .maskCommand)
    try expectTable(app, original)

    try clickText(app, "After the table.")
    try chooseTableContextAction(app, "在上方插入行", inCell: "Apple")
    try expectTable(app, [header, pear, ["", ""], apple])
    try chooseTableContextAction(app, "在右侧插入列", inCell: "Apple")
    try expectTable(app, [["Name", "", "Count"], ["Pear", "", "3"], ["", "", ""], ["Apple", "", "5"]])
    try chooseTableContextAction(app, "删除列", inCell: "Count")
    try expectTable(app, [["Name", ""], ["Pear", ""], ["", ""], ["Apple", ""]])
    try chooseTableContextAction(app, "删除行", inCell: "Apple")
    try expectTable(app, [["Name", ""], ["Pear", ""], ["", ""]])
}

func deleteRanges(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    func deleteAtCaret() {
        press(kVK_ANSI_L, flags: [.maskCommand, .maskAlternate, .maskShift])
    }

    try requireForeground(application)
    let prose = "甲完成了。乙待确认。丙已发布。"
    try placeDocumentCaret(app, in: prose, offset: 6)
    deleteAtCaret()
    _ = try waitForText(app, "甲完成了。丙已发布。")
    press(kVK_ANSI_Z, flags: .maskCommand)
    _ = try waitForText(app, prose)
    press(kVK_ANSI_Z, flags: [.maskCommand, .maskShift])
    _ = try waitForText(app, "甲完成了。丙已发布。")

    try placeDocumentCaret(app, in: "middle", offset: 2)
    deleteAtCaret()
    _ = try waitForText(app, "top\nbottom")

    // Crossing into a formula opens its source in the rendered editor.
    try placeDocumentCaret(app, in: "Formula follows.", offset: "Formula follows.".utf16.count)
    press(kVK_RightArrow)
    _ = try waitForText(app, "a +\nb +\nc")
    try placeDocumentCaret(app, in: "b +", offset: 1)
    deleteAtCaret()
    _ = try waitForText(app, "a +\nc")

    try clickText(app, "Apple", column: 2)
    try expectCaret(app, "Apple", column: 2)
    deleteAtCaret()
    try expectTable(app, [["Name", "Count"], ["Pear", "3"]])
}

func quickOpenFiles(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    func searchField() -> AXUIElement? {
        firstElement(app) {
            attribute($0, kAXPlaceholderValueAttribute as CFString) as? String == "搜索要打开的文件"
        }
    }

    func openResult(_ query: String, visible: [String], expectedDocument: String) throws {
        try requireForeground(application)
        press(kVK_ANSI_P, flags: .maskCommand)
        let search = try waitFor("Quick Open did not appear for \(query)", searchField)
        let focus = AXUIElementSetAttributeValue(search, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        if focus != .success {
            try click(search)
        }
        _ = try waitFor("The Quick Open input did not gain focus") {
            guard let focused = attribute(app, kAXFocusedUIElementAttribute as CFString),
                  CFEqual(focused, search) else { return nil as AXUIElement? }
            return search
        }
        let keyCodes: [Character: Int] = [
            "r": kVK_ANSI_R, "e": kVK_ANSI_E, "a": kVK_ANSI_A, "d": kVK_ANSI_D, "m": kVK_ANSI_M
        ]
        for character in query {
            press(keyCodes[character]!, text: String(character))
        }
        _ = try waitFor("The Quick Open input did not receive \(query)") {
            attribute(search, kAXValueAttribute as CFString) as? String == query ? search : nil
        }
        _ = try waitFor("Quick Open did not show \(visible) for \(query)") {
            guard let searchFrame = bounds(search) else { return nil as Bool? }
            let allListed = visible.allSatisfy { filename in
                firstElement(app) { item in
                    guard attribute(item, kAXRoleAttribute as CFString) as? String == "AXStaticText",
                          let label = attribute(item, kAXValueAttribute as CFString) as? String,
                          label.hasSuffix(filename), let frame = bounds(item) else { return false }
                    return frame.midY > searchFrame.midY && frame.minX >= searchFrame.minX - 20
                        && frame.minX < searchFrame.maxX
                } != nil
            }
            return allListed ? true : nil
        }
        press(kVK_Return)
        _ = try waitForText(app, expectedDocument)
        _ = try waitFor("Quick Open did not close after opening the file") {
            searchField() == nil ? true : nil
        }
    }

    _ = try waitForText(app, "Quick Open starting document.")
    // Editor commands register on a deferred startup task.
    RunLoop.current.run(until: Date().addingTimeInterval(0.55))
    try openResult("read", visible: ["Read.md", "README.md", "R-e-a-d guide.md"],
                   expectedDocument: "Quick Open exact result.")
    try openResult("rdme", visible: ["README.md", "R-d-M-e guide.md"],
                   expectedDocument: "Quick Open README result.")
}

func editTable(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    let cell = try waitFor("The last cell did not appear") {
        firstElement(app) { element in
            attribute(element, kAXRoleAttribute as CFString) as? String == "AXTextArea"
                && attribute(element, kAXValueAttribute as CFString) as? String == "3"
        }
    }
    _ = try waitFor("The flow diagram did not render its node labels") {
        firstElement(app) { element in
            let content = attribute(element, kAXValueAttribute as CFString) as? String ?? ""
            return content.contains("Native start\nNative end")
        }
    }
    try requireForeground(application)
    try click(cell)
    press(48)
    _ = try waitFor("Tab did not append a third table row") {
        firstElement(app) { element in
            let rows = attribute(element, kAXRowsAttribute as CFString) as? [AXUIElement]
            return attribute(element, kAXRoleAttribute as CFString) as? String == "AXTable"
                && rows?.count == 3
        }
    }
    try requireForeground(application)
    press(0, text: "Apple")
}

func editSource(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    func text(_ value: String) -> AXUIElement? {
        firstElement(app) { attribute($0, kAXValueAttribute as CFString) as? String == value }
    }
    func toggle(_ title: String) -> AXUIElement? {
        firstElement(app) { attribute($0, kAXTitleAttribute as CFString) as? String == title }
    }
    let first = try waitFor("The opening paragraph did not appear") { text("Viewport line 01.") }
    let target = try waitFor("The target paragraph did not appear") { text("Viewport line 20.") }
    let window = try waitFor("The editor window has no bounds") {
        (attribute(app, kAXWindowsAttribute as CFString) as? [AXUIElement])?.first.flatMap(bounds)
    }
    guard let firstFrame = bounds(first), let targetFrame = bounds(target) else {
        throw TestFailure(message: "The document has no accessibility bounds")
    }

    try requireForeground(application)
    try click(first)
    let scrollPoint = CGPoint(x: firstFrame.midX, y: window.midY)
    CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: scrollPoint, mouseButton: .left)?
        .post(tap: .cghidEventTap)
    RunLoop.current.run(until: Date().addingTimeInterval(0.15))
    let distance = targetFrame.minY - window.minY - 120
    let scroll = CGEvent(scrollWheelEvent2Source: nil, units: .pixel,
                         wheelCount: 1, wheel1: -Int32(distance), wheel2: 0, wheel3: 0)
    scroll?.location = scrollPoint
    scroll?.post(tap: .cghidEventTap)

    func visibleTarget() -> AXUIElement? {
        firstElement(app) { element in
            guard attribute(element, kAXValueAttribute as CFString) as? String == "Viewport line 20.",
                  let frame = bounds(element) else { return false }
            return frame.minY > window.minY && frame.maxY < window.maxY - 32
        }
    }
    _ = try waitFor("The target paragraph did not scroll into view in the editor", visibleTarget)
    let source = try waitFor("The source mode button did not appear") { toggle("切换源码模式") }
    try requireForeground(application)
    try click(source)
    let exitSource = try waitFor("The source editor did not open") { toggle("退出源代码模式") }
    _ = try waitFor("Source mode did not show the same document section", visibleTarget)
    try click(exitSource)
    let reopenSource = try waitFor("The rendered editor did not return") { toggle("切换源码模式") }
    _ = try waitFor("The rendered editor did not restore its scroll position", visibleTarget)
    try click(reopenSource)
    _ = try waitFor("The source editor did not reopen") { toggle("退出源代码模式") }
    try requireForeground(application)
    press(0, text: "AnchorText")
}

func navigateOutline(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    let search = try waitFor("The outline search field did not appear") {
        firstElement(app) { element in
            attribute(element, kAXRoleAttribute as CFString) as? String == "AXTextField"
                && attribute(element, kAXPlaceholderValueAttribute as CFString) as? String == "搜索标题"
        }
    }
    let window = try waitFor("The editor window has no bounds") {
        (attribute(app, kAXWindowsAttribute as CFString) as? [AXUIElement])?.first.flatMap(bounds)
    }
    func marker() -> CGRect? {
        firstElement(app) { attribute($0, kAXValueAttribute as CFString) as? String == "Offline result marker." }
            .flatMap(bounds)
    }
    let initial = try waitFor("The target section did not appear in the document", marker)
    guard initial.minY > window.maxY else {
        throw TestFailure(message: "The navigation target must start below the viewport")
    }
    try requireForeground(application)
    try click(search)
    press(0, text: "Deployment")
    _ = try waitFor("Typing did not populate the outline filter") {
        attribute(search, kAXValueAttribute as CFString) as? String == "Deployment" ? search : nil
    }
    press(125)
    press(125)
    press(36)
    _ = try waitFor("Enter did not navigate to the second matching heading") {
        guard let frame = marker() else { return nil as CGRect? }
        return frame.minY > window.minY && frame.maxY < window.maxY - 32 ? frame : nil
    }
}

func navigateDocumentToc(_ app: AXUIElement, _ application: NSRunningApplication) throws {
    let window = try waitFor("The editor window did not appear") {
        (attribute(app, kAXWindowsAttribute as CFString) as? [AXUIElement])?.first
    }
    guard let windowBounds = bounds(window) else {
        throw TestFailure(message: "The editor window has no bounds")
    }
    func control(_ label: String, role: String? = "AXButton") -> AXUIElement? {
        firstElement(window) { element in
            if let role, attribute(element, kAXRoleAttribute as CFString) as? String != role {
                return false
            }
            return [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].contains {
                attribute(element, $0 as CFString) as? String == label
            }
        }
    }
    func headingFrame() -> CGRect? {
        firstElement(window) {
            guard let text = editorText($0) else { return false }
            return text == "Native deployment" || text == "## Native deployment"
        }.flatMap(bounds)
    }

    try requireForeground(application)
    try clickText(app, "Directory fixture.")
    let paragraph = try waitFor("The footer paragraph menu was unavailable") { control("段落", role: nil) }
    try click(paragraph)
    let insert = try waitFor("The body TOC command did not appear in the paragraph menu") {
        control("目录", role: "AXMenuItem")
    }
    try click(insert)
    let deployment = try waitFor("The in-document deployment entry did not appear") {
        control("Native deployment")
    }
    let before = try waitFor("The deployment heading did not appear", headingFrame)
    guard before.minY > windowBounds.maxY else {
        throw TestFailure(message: "The TOC target must start below the viewport")
    }
    try click(deployment)
    _ = try waitFor("The TOC did not reveal the deployment heading") {
        guard let frame = headingFrame(), frame.minY >= windowBounds.minY,
              frame.maxY <= windowBounds.maxY else { return nil as CGRect? }
        return frame
    }
    try requireForeground(application)
    press(0, text: "Revised ")
    _ = try waitFor("The document TOC did not reflect the edited heading") {
        control("Revised Native deployment")
    }
}

func exportPdf(_ app: AXUIElement, _ application: NSRunningApplication, _ markdown: URL) throws {
    func button(_ titles: Set<String>) -> AXUIElement? {
        firstElement(app) { element in
            let title = attribute(element, kAXTitleAttribute as CFString) as? String ?? ""
            return attribute(element, kAXRoleAttribute as CFString) as? String == "AXButton"
                && titles.contains(title)
        }
    }
    _ = try waitFor("The PDF export fixture did not load") {
        firstElement(app) { element in
            let content = attribute(element, kAXValueAttribute as CFString) as? String ?? ""
            return content.contains("PDF export verification")
        }
    }
    try requireForeground(application)
    press(14, flags: [.maskControl, .maskAlternate])
    let confirm = try waitFor("The PDF export dialog did not open") { button(["导出"]) }
    guard AXUIElementPerformAction(confirm, kAXPressAction as CFString) == .success else {
        throw TestFailure(message: "Could not confirm the PDF export options")
    }
    let save = try waitFor("The native save panel did not open") { button(["Save", "存储", "保存"]) }
    guard AXUIElementPerformAction(save, kAXPressAction as CFString) == .success else {
        throw TestFailure(message: "Could not confirm the PDF destination")
    }

    let destination = markdown.deletingPathExtension().appendingPathExtension("pdf")
    let pdf = try waitFor("The selected PDF file was not created") { PDFDocument(url: destination) }
    guard let box = pdf.page(at: 0)?.bounds(for: .mediaBox),
          pdf.pageCount > 1, abs(box.width - 595) < 2, abs(box.height - 842) < 2,
          let text = pdf.string, text.contains("PDF export verification"),
          text.contains("Last page content") else {
        throw TestFailure(message: "The PDF did not preserve A4 pagination and the full document")
    }
    guard let firstPageText = pdf.page(at: 0)?.string, firstPageText.contains("Table of Contents"),
          firstPageText.contains("Last page content"), !text.contains("[TOC]") else {
        throw TestFailure(message: "The PDF did not render the in-document table of contents")
    }
    guard let heading = pdf.outlineRoot?.child(at: 0),
          heading.label == "PDF export verification",
          let section = heading.child(at: 0), section.label == "Last page content",
          let page = section.destination?.page, pdf.index(for: page) > 0 else {
        throw TestFailure(message: "The PDF did not contain nested bookmarks with page destinations")
    }
    guard pdf.page(at: 0)?.annotations.contains(where: {
        $0.url?.absoluteString == "https://example.com/reference"
    }) == true else {
        throw TestFailure(message: "The original document hyperlink was lost")
    }
    for index in 0..<pdf.pageCount {
        let annotations = pdf.page(at: index)?.annotations ?? []
        if annotations.contains(where: { $0.url?.host == "mymark.invalid" }) {
            throw TestFailure(message: "A bookmark marker leaked into the saved PDF")
        }
    }
}

func changeReadingSpeed(_ app: AXUIElement, _ application: NSRunningApplication, _ profile: URL) throws {
    func named(_ element: AXUIElement, _ name: String) -> Bool {
        [kAXDescriptionAttribute, kAXTitleAttribute, kAXValueAttribute].contains {
            attribute(element, $0 as CFString) as? String == name
        }
    }
    func checkStatistics(minutes: String) throws {
        let trigger = try waitFor("The document statistics button did not appear") {
            firstElement(app) { named($0, "打开文档统计") }
        }
        try hover(trigger)
        _ = try waitFor("The statistics did not show \(minutes) minutes for 600 words") {
            guard firstElement(app, matching: { named($0, "分钟") }) != nil,
                  firstElement(app, matching: { named($0, "600") }) != nil else { return nil as AXUIElement? }
            return firstElement(app) { named($0, minutes) }
        }
    }

    try requireForeground(application)
    try checkStatistics(minutes: "3")
    press(kVK_ANSI_Comma, flags: .maskCommand)
    let settings = try waitFor("The settings window did not open") {
        let windows = attribute(app, kAXWindowsAttribute as CFString) as? [AXUIElement] ?? []
        return windows.first { firstElement($0, matching: { named($0, "外观") }) != nil }
    }
    let appearance = try waitFor("The appearance settings did not appear") {
        firstElement(settings) { named($0, "外观") }
    }
    try click(appearance)
    let speed = try waitFor("The reading speed field did not appear") {
        firstElement(settings) {
            let role = attribute($0, kAXRoleAttribute as CFString) as? String
            return ["AXTextField", "AXIncrementor"].contains(role ?? "") && named($0, "阅读速度（词/分钟）")
        }
    }
    guard let settingsFrame = bounds(settings), let speedFrame = bounds(speed) else {
        throw TestFailure(message: "The settings scroll area could not be located")
    }
    if !settingsFrame.contains(speedFrame) {
        let point = CGPoint(x: settingsFrame.minX + settingsFrame.width * 0.7, y: settingsFrame.midY)
        let delta = Int32(settingsFrame.midY - speedFrame.midY)
        let scroll = CGEvent(scrollWheelEvent2Source: nil, units: .pixel,
                             wheelCount: 1, wheel1: delta, wheel2: 0, wheel3: 0)
        scroll?.location = point
        scroll?.post(tap: .cghidEventTap)
        _ = try waitFor("The reading speed field could not be scrolled into view") {
            guard let frame = bounds(speed), settingsFrame.contains(frame) else { return nil as CGRect? }
            return frame
        }
    }
    try click(speed)
    _ = try waitFor("The reading speed field did not receive keyboard focus") {
        let focused = attribute(speed, kAXFocusedAttribute as CFString) as? Bool
        return focused == true ? speed : nil
    }
    press(kVK_UpArrow)
    press(kVK_Tab)
    let preferences = profile.appendingPathComponent("preferences.json")
    _ = try waitFor("The reading speed was not saved in the preferences") {
        guard let data = try? Data(contentsOf: preferences),
              let stored = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              stored["readingSpeed"] as? Int == 300 else { return nil as Bool? }
        return true
    }

    if let close = attribute(settings, kAXCloseButtonAttribute as CFString),
       CFGetTypeID(close) == AXUIElementGetTypeID() {
        try click(close as! AXUIElement)
    } else {
        let close = try waitFor("The settings close button did not appear") {
            firstElement(settings) {
                attribute($0, kAXRoleAttribute as CFString) as? String == "AXButton" && named($0, "关闭")
            }
        }
        try click(close)
    }
    try checkStatistics(minutes: "2")
}

func exportHtml(_ app: AXUIElement, _ application: NSRunningApplication, _ markdown: URL) throws {
    let windowFrame = try waitFor("The editor window did not expose its bounds") {
        (attribute(app, kAXWindowsAttribute as CFString) as? [AXUIElement])?.first.flatMap(bounds)
    }
    func control(_ title: String, roles: Set<String>? = nil, inFooter: Bool = false) -> AXUIElement? {
        firstElement(app) { element in
            let role = attribute(element, kAXRoleAttribute as CFString) as? String ?? ""
            guard roles?.contains(role) != false, let frame = bounds(element), !frame.isEmpty else { return false }
            if inFooter && (frame.minY < windowFrame.maxY - 44 || frame.midY > windowFrame.maxY) {
                return false
            }
            return [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].contains { name in
                attribute(element, name as CFString) as? String == title
            }
        }
    }

    func openExportOptions() throws {
        try requireForeground(application)
        let file = try waitFor("The footer File menu was unavailable") {
            control("文件", inFooter: true)
        }
        try click(file)
        let export = try waitFor("The File menu did not show Export") {
            control("导出", roles: ["AXMenuItem"])
        }
        try hover(export)
        let html = try waitFor("The Export menu did not show the HTML option") {
            control("导出为 HTML", roles: ["AXMenuItem"])
        }
        try click(html)
        _ = try waitFor("The HTML export dialog did not open") {
            control("导出", roles: ["AXButton"])
        }
    }

    func saveExport(as filename: String) throws {
        let confirm = try waitFor("The export confirmation was unavailable") {
            control("导出", roles: ["AXButton"])
        }
        guard AXUIElementPerformAction(confirm, kAXPressAction as CFString) == .success else {
            throw TestFailure(message: "Could not confirm the HTML export options")
        }
        let save = try waitFor("The native HTML save panel did not open") {
            control("Save", roles: ["AXButton"]) ?? control("存储", roles: ["AXButton"])
                ?? control("保存", roles: ["AXButton"])
        }
        guard AXUIElementPerformAction(save, kAXPressAction as CFString) == .success else {
            throw TestFailure(message: "Could not confirm the HTML destination")
        }
        let destination = markdown.deletingPathExtension().appendingPathExtension("html")
        _ = try waitFor("The selected HTML file was not created") {
            FileManager.default.fileExists(atPath: destination.path) ? destination : nil
        }
        try FileManager.default.moveItem(at: destination, to: markdown.deletingLastPathComponent()
            .appendingPathComponent(filename))
    }

    func pageText(_ title: String, id: String) -> AXUIElement? {
        control(title, roles: ["AXTextArea"]) ?? firstElement(app) { element in
            attribute(element, "AXDOMIdentifier" as CFString) as? String == id
        }
    }

    func outlineSwitch() -> AXUIElement? {
        control("侧栏大纲", roles: ["AXCheckBox", "AXSwitch", "AXButton"])
    }

    func chooseFormat(_ label: String, styled: Bool) throws {
        if (outlineSwitch() != nil) == styled { return }
        let format = try waitFor("The HTML style selector did not appear") {
            control("HTML 样式", roles: ["AXComboBox", "AXTextField", "AXPopUpButton"])
        }
        try click(format)
        let option = try waitFor("The \(label) option did not appear") {
            control(label, roles: ["AXStaticText", "AXMenuItem", "AXRow", "AXListBoxOption"])
        }
        try click(option)
        _ = try waitFor("The selected export format did not take effect") {
            (outlineSwitch() != nil) == styled ? true : nil
        }
    }

    func fillPageText(_ title: String, id: String, value: String) throws {
        let field = try waitFor("The \(title) input did not appear") {
            pageText(title, id: id)
        }
        if AXUIElementSetAttributeValue(field, kAXFocusedAttribute as CFString, kCFBooleanTrue) != .success {
            try click(field)
        }
        _ = try waitFor("The \(title) input did not receive focus") {
            guard let focused = attribute(app, kAXFocusedUIElementAttribute as CFString),
                  CFEqual(focused, field) else { return nil as AXUIElement? }
            return field
        }
        guard AXUIElementSetAttributeValue(field, kAXValueAttribute as CFString, value as CFString) == .success else {
            throw TestFailure(message: "Could not fill the \(title) input")
        }
        _ = try waitFor("The \(title) input did not accept its value") {
            attribute(field, kAXValueAttribute as CFString) as? String == value ? field : nil
        }
    }

    _ = try waitForText(app, "Opening content.")
    try openExportOptions()
    try chooseFormat("带主题样式", styled: true)
    let outline = try waitFor("The sidebar outline switch did not appear", outlineSwitch)
    if attribute(outline, kAXValueAttribute as CFString) as? Int != 1 {
        try click(outline)
    }
    _ = try waitFor("The sidebar outline switch was not turned on") {
        attribute(outline, kAXValueAttribute as CFString) as? Int == 1 ? outline : nil
    }
    try fillPageText("网页页头", id: "html-export-header", value: "Edition & Reference")
    try fillPageText("网页页尾", id: "html-export-footer", value: "Copyright 2026")
    try saveExport(as: "Styled export.html")
    _ = try waitForText(app, "Opening content.")

    try openExportOptions()
    try chooseFormat("无样式", styled: false)
    try saveExport(as: "Unstyled export.html")
    _ = try waitForText(app, "Opening content.")
}

func refreshProjectFolder(_ app: AXUIElement, _ application: NSRunningApplication, _ markdown: URL) throws {
    let directory = markdown.deletingLastPathComponent()
    let window = try waitFor("The editor window did not appear") {
        (attribute(app, kAXWindowsAttribute as CFString) as? [AXUIElement])?.first
    }
    func named(_ name: String, role: String? = nil) -> AXUIElement? {
        firstElement(window) { element in
            if let role, attribute(element, kAXRoleAttribute as CFString) as? String != role {
                return false
            }
            return [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].contains {
                attribute(element, $0 as CFString) as? String == name
            }
        }
    }

    try requireForeground(application)
    let root = try waitFor("The folder was not mounted in the sidebar") {
        named(directory.lastPathComponent, role: "AXButton")
    }
    let expanded = try waitFor("The folder scan did not populate the tree") {
        named("open-folder", role: "AXStaticText")
    }
    try click(expanded)
    let previousChild = try waitFor("The child did not appear in the expanded folder") {
        named("visible-child.md", role: "AXStaticText")
    }

    let draft = "Active draft."
    try clickText(app, draft, column: draft.utf16.count)
    press(0, text: " Pending edit.")
    _ = try waitForText(app, "Active draft. Pending edit.")

    let openFolder = directory.appendingPathComponent("open-folder")
    try "Created outside MyMark.\n".write(to: openFolder.appendingPathComponent("fresh-file.md"), atomically: true, encoding: .utf8)
    try click(root, button: .right)
    let refresh = try waitFor("The folder context menu lacked its refresh action") {
        named("刷新文件夹", role: "AXMenuItem")
    }
    try click(refresh)
    _ = try waitFor("The refresh did not rebuild the project tree") {
        guard let child = named("visible-child.md", role: "AXStaticText"),
              !CFEqual(child, previousChild) else { return nil as AXUIElement? }
        return child
    }
    _ = try waitFor("Refresh did not show the new file in the already expanded folder") {
        named("fresh-file.md", role: "AXStaticText")
    }
    guard named("visible-child.md", role: "AXStaticText") != nil,
          named("closed-folder", role: "AXStaticText") != nil,
          named("collapsed-child.md", role: "AXStaticText") == nil,
          try String(contentsOf: markdown, encoding: .utf8) == "Active draft.\n" else {
        throw TestFailure(message: "Refresh changed the folders' expansion or saved the pending edit")
    }
    _ = try waitForText(app, "Active draft. Pending edit.")
}

func insertConfiguredImage(
    _ app: AXUIElement, _ application: NSRunningApplication, _ markdown: URL, folder: String
) throws {
    let project = markdown.deletingLastPathComponent()
    let source = project.appendingPathComponent("source.png")
    try requireForeground(application)
    let paragraph = "Insert local image."
    try clickText(app, paragraph, column: 1)
    try expectCaret(app, paragraph, column: 1)
    press(kVK_ANSI_I, flags: [.maskCommand, .maskShift])
    let input = try waitFor("The insert-image path field did not open") {
        firstElement(app) {
            attribute($0, kAXPlaceholderValueAttribute as CFString) as? String == "图片链接或本地路径"
        }
    }
    let focus = AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    if focus != .success {
        try click(input)
    }
    _ = try waitFor("The image path field did not gain focus") {
        guard let focused = attribute(app, kAXFocusedUIElementAttribute as CFString),
              CFEqual(focused, input) else { return nil as AXUIElement? }
        return input
    }
    let entered = AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, source.path as CFString)
    guard entered == .success else {
        throw TestFailure(message: "The local path could not be entered in the image field")
    }
    _ = try waitFor("The image path field did not receive the local path") {
        attribute(input, kAXValueAttribute as CFString) as? String == source.path ? input : nil
    }
    let confirm = try waitFor("The embed-image button did not appear") {
        firstElement(app) { element in
            [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].contains {
                attribute(element, $0 as CFString) as? String == "嵌入图片"
            }
        }
    }
    try click(confirm)
    let destination = project.appendingPathComponent(folder)
    _ = try waitFor("The image was not copied to \(folder)") {
        guard let files = try? FileManager.default.contentsOfDirectory(atPath: destination.path),
              files.count == 1 else { return nil as String? }
        return files.first
    }
}

func run() throws {
    guard CommandLine.arguments.count == 5, AXIsProcessTrusted(), CGPreflightPostEventAccess() else {
        throw TestFailure(message: "Pass the test bundle, fixture, isolated profile and scenario from a process with macOS Accessibility access")
    }
    let bundleURL = URL(fileURLWithPath: CommandLine.arguments[1])
    let fileURL = URL(fileURLWithPath: CommandLine.arguments[2])
    let originalMarkdown = try String(contentsOf: fileURL, encoding: .utf8)
    guard Bundle(url: bundleURL)?.bundleIdentifier == "com.mymark.stable-e2e",
          NSRunningApplication.runningApplications(withBundleIdentifier: "com.mymark.stable-e2e").isEmpty else {
        throw TestFailure(message: "Use an isolated com.mymark.stable-e2e bundle with no other instance running")
    }
    let configuration = NSWorkspace.OpenConfiguration()
    let scenario = CommandLine.arguments[4]
    configuration.arguments = ["--user-data-dir", CommandLine.arguments[3]]
    if ["quick-open", "refresh-folder"].contains(scenario) {
        configuration.arguments.append(fileURL.deletingLastPathComponent().path)
    }
    configuration.arguments.append(fileURL.path)
    var opening: Result<NSRunningApplication, Error>?
    NSWorkspace.shared.openApplication(at: bundleURL, configuration: configuration) { app, error in
        DispatchQueue.main.async {
            if let app {
                opening = .success(app)
            } else {
                opening = .failure(error ?? TestFailure(message: "Could not launch MyMark"))
            }
        }
    }
    let application = try waitFor("MyMark did not launch") { opening }.get()
    defer { application.terminate() }
    _ = try waitFor("The isolated MyMark window did not become active") {
        NSWorkspace.shared.frontmostApplication?.processIdentifier == application.processIdentifier ? true : nil
    }
    let app = AXUIElementCreateApplication(application.processIdentifier)
    switch scenario {
    case "table":
        try editTable(app, application)
    case "source":
        try editSource(app, application)
    case "outline":
        try navigateOutline(app, application)
        return
    case "document-toc":
        try navigateDocumentToc(app, application)
    case "pdf":
        try exportPdf(app, application, fileURL)
        return
    case "html":
        try exportHtml(app, application, fileURL)
        return
    case "move-blocks":
        try moveBlocks(app, application)
    case "table-commands":
        try useTableCommands(app, application)
    case "delete-ranges":
        try deleteRanges(app, application)
    case "quick-open":
        try quickOpenFiles(app, application)
        return
    case "refresh-folder":
        try refreshProjectFolder(app, application, fileURL)
    case "reading-speed":
        try changeReadingSpeed(app, application, URL(fileURLWithPath: CommandLine.arguments[3]))
        return
    case "image-document-directory", "image-global-directory":
        let folder = scenario == "image-document-directory" ? "tutorial.assets" : "assets"
        try insertConfiguredImage(app, application, fileURL, folder: folder)
    default:
        throw TestFailure(message: "Unknown native editor scenario")
    }
    try requireForeground(application)
    press(kVK_ANSI_S, flags: .maskCommand)

    let markdown = try waitFor("Saving did not write the edit") {
        guard let value = try? String(contentsOf: fileURL, encoding: .utf8),
              value != originalMarkdown else { return nil as String? }
        return value
    }
    print(markdown, terminator: "")
}

do {
    try run()
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
