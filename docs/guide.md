**English** · [Русский](ru/guide.md)

# Guide to the editor

This page describes what you can do in the Pinpeck editor. Installation, connecting an agent and the first note are in the [README](../README.md). Every button in the editor shows its name when you point at it, and the names here are the same.

- [Open the editor](#open-the-editor)
- [Select elements](#select-elements)
- [Write the note](#write-the-note)
- [Record a voice note](#record-a-voice-note)
- [Attach pictures and Figma layers](#attach-pictures-and-figma-layers)
- [Take and mark up screenshots](#take-and-mark-up-screenshots)
- [Edit on the page](#edit-on-the-page)
- [Show several states](#show-several-states)
- [Copy to Figma](#copy-to-figma)
- [Work with saved notes](#work-with-saved-notes)
- [Keyboard shortcuts](#keyboard-shortcuts)

## Open the editor

Open an HTTP or HTTPS page and click the Pinpeck icon or press **Alt+Shift+Q**. To close the editor, click **×** or press Esc. The draft stays.

In **Settings** you choose the language, the placement of the editor and other defaults. **Browser panel** makes room for the editor beside the page. **Window**, **Left** and **Right** cover a part of the page. Pinpeck remembers the layout and the position of the window. Changing the language keeps the selection and the draft.

### Use the page while the editor is open

While a selection tool is active, a click selects an element. The mouse wheel still scrolls the page or the list under the pointer. To click on the page itself, choose the hand in the toolbar or press **Alt+Shift+E**. Press the keys again to return to the last tool, or choose another tool. The draft stays open.

### Reload the page or go to another one

| What happens                          | The editor                                                                                                                                                                                                                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You reload or follow a link on a site | Stays open with the same layout and tool, and appears as soon as the page starts loading.                                                                                                                                                                                         |
| The address changes without a reload  | Stays open with the hand active. Each address has its own draft. If the new one has none, the text you typed goes along, and Pinpeck saves a separate copy once you change it or select something. Selections, screenshots and edits of a saved note stay with the first address. |
| You go to another site                | Closes. The draft of the first site stays.                                                                                                                                                                                                                                        |

## Select elements

| Tool                                      | How to use it                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Comment on an element** (speech bubble) | Active when the editor opens. Click the page and type. The tip of the bubble marks the point you clicked, and the agent gets its coordinates. Small targets such as a status dot work too. |
| **Rectangle**                             | Drag over several elements or over an empty area.                                                                                                                                          |
| **Lasso**                                 | Draw around the elements. The line settles into one frame around them.                                                                                                                     |
| **Distance** (ruler)                      | Drag over a gap to see its size. **Insert into note** puts the numbers into the comment.                                                                                                   |

A click, a rectangle or a lasso takes a link or button as a whole. To point at the price or heading inside it, click that spot and press **Select child** (the down arrow in the toolbar). **Select parent** (the up arrow) returns to the whole link, or takes what is around a small target.

With a selection tool active, open Chrome DevTools and select a visible element in the **Elements** tree. In the sidebar next to the tree, open **Pinpeck** and click **Add to selection**. The element joins the current selection with the same screenshot settings. Clicking again keeps it selected.

Frames, images, video, SVG, canvas, form fields and web components always stay single targets. For a part of one, select an area. When you click a web component or a frame of the same site, the agent also learns what was under the pointer.

### Give each element a role

The selected elements are listed under **Elements**. Hover over a row to see its element on the page. Clear the checkbox to leave the element out of the note.

- **Change** · The agent should change this element. This is the default.
- **Reference** · A sample for the others.
- **Keep** · The element should stay as it is.

Click a number such as `@1` to insert the reference into the comment. **Comparison** shows how the selected elements differ in size and style, and **Insert into note** adds a value to the comment.

### Refine the selection

- **Add or remove** · Ctrl+click toggles one element. Ctrl+drag adds an area.
- **Move or resize the frame** · Turn on **Adjust bounds** and drag the frame or its handles. After a lasso it is on already. The arrow keys move the frame by 1 px, or by 10 px with Shift. Esc finishes. The current screenshot is cropped again.
- **Keep the edges where you put them** · When you release a handle, the frame fits the selected elements and then follows them as their content grows or shrinks. To prevent that, turn off **Fit frame to elements after resizing** in **Settings**. The frame of an empty area always stays as you drew it.
- **Clear** · Click an empty area of the page or **Clear selection** (the dashed square with an ×). The text, pictures and recordings stay in the draft. **Undo selection** restores what was selected.

If the page updates, Pinpeck keeps the selection while it can identify the same elements. The screenshot stays as it was taken. If an element is lost, select it again. Your text stays.

## Write the note

The comment box opens beside the selection. Start typing or press **Ctrl+V**: the text or picture goes into the comment without a click in it. Until you type the first letter, the arrow keys move the frame.

If the box is in the way:

- Drag its **Comment** header. Double-click the header to bring the box back. This works on a screenshot too.
- Hold Ctrl and move the pointer. The box fades and lets clicks through to the elements under it.
- Press Esc while typing. The text and finished recordings move to the panel until the next selection.
- Click **×** in the box. The comment stays in the panel from then on. To change that, use **Settings → Comment box**.

The box is part of the page, so a site can see what you type in it. If that matters, [write in the browser panel](privacy.md#what-a-site-can-see).

**Agent preview** in the panel shows the text of the note as the agent gets it. **Copy note** puts the same text on the clipboard, without pictures and sound.

To save, click **Save** or the up arrow in the comment box, or press **Ctrl+Enter**. The editor stays open for the next note. If there is nothing in the note but a selection, Pinpeck asks once what to change. Save again to keep it as it is. A note can take up to 32 MB.

### Drafts

Each page address has its own draft. It survives closing the editor, a reload and a change of address. If you are recording at that moment, the recording is stopped and added to it. **Discard draft** (the eraser next to the note title) clears the text, attachments and selection.

A reload loses unsaved drawings, numbered comments and masks. The screenshot mode is restored, but capture is paused: check the page and click **Capture now**, or choose **Off**. A new selection resumes capture too, unless the lost screenshot had a mask or drawings. Apply a lost mask again before you save.

## Record a voice note

1. Select a target and click **Record voice note** below the text. The arrow next to the button chooses the microphone. If Chrome asks for access, allow it for Pinpeck.
2. Speak when the timer appears. The button next to the timer pauses and resumes the recording.
3. Click **Stop** to listen. **×** or Esc cancels the recording.

A recording stops after five minutes, not counting pauses, or when you switch tabs. A note holds up to four recordings. To use an existing one, click **File** and choose an MP3, WAV, M4A or WebM file of up to 2 MiB. You can save a note with a recording and no text.

### Turn speech into text

Turn on **Write down what I say** in **Settings**. Pinpeck downloads the GigaAM v4 speech model from huggingface.co once, 251 MB, and checks it. The model knows Russian and English and works on your computer. The sound stays there during transcription.

The words appear under the timer while you speak, and after a pause Pinpeck corrects them. The finished text stands under the recording, where you can edit it. The agent gets both. Names and terms are misheard most often, so read the text before you save. If you save at once, Pinpeck waits up to 20 seconds for the last words and adds later ones to the saved note, even if you leave the page.

A recording without text has a captions button next to it. The model takes up to 1 GB of memory while it works and for a minute after that. To delete it from the disk, turn the option off and click **Remove the model**.

## Attach pictures and Figma layers

A note holds up to four attachments that show the result you want.

- **Picture** · Click **File** and choose a PNG, JPEG or WebP, or copy a picture and press **Ctrl+V** in the comment. Pinpeck compresses pictures over 1 MiB.
- **Figma layers** · Select a frame in Figma, press **Ctrl+C**, then **Ctrl+V** in the comment. The agent gets a text outline: nesting, sizes, auto layout, colors, type, variables and components with their properties. Vector shapes and pictures are only named. To show how the frame looks, attach it as a picture too: right-click it in Figma and choose **Copy/Paste as → Copy as PNG**.

A very large Figma fragment is cut, and the attachment shows how many layers fit. Figma doesn’t document its clipboard format and can change it. If Pinpeck can’t read the layers, it asks you to paste a picture instead.

Masks don’t apply to attachments, and a fragment keeps the text of its layers. Check both for personal data.

## Take and mark up screenshots

![Two arrows point to the outer View trail buttons. A box marks the middle button as the reference.](../assets/studio-en.png)

Screenshots are off at first. Choose **Detail** for the selected area, **Viewport** for the visible part of the tab or **Both**. Pinpeck remembers the choice for new notes. If the frame cuts through an element, **Expand detail to fit selected elements** widens the detail. All checked elements are in the note either way.

Click a thumbnail to open the screenshot. **Markup** has a pencil, arrows, shapes, text, step numbers, a highlighter, a copy of an element, masks and the bounds of the detail. **For the agent** shows the picture that will be sent.

Your drawings, masks and numbered comments are part of that picture, and so are the dimensions if you turn them on. The dashed frames, `@` labels and the mark of your click are not: the agent gets their places as numbers.

### Comment on a spot in the picture

Choose **Comment** in **Markup** and click the spot. Type, record your voice or do both, then click **Add comment** or press Enter. Shift+Enter starts a new line. A comment holds up to four recordings. Click its number to edit or delete it, or drag the number to move it.

To change the comments of a saved note, open **Notes**, click **Edit** and then the saved screenshot. When you are finished, click **Done** and **Save**. The comments stay at their places in the picture even if the page has changed. Earlier drawings and masks can no longer be changed.

### Cover private details

Choose the mask in **Markup** and drag over the place. It covers both screenshots and copies of the masked objects. If it touches a selected element, the agent doesn’t get the label, texts and links of that element. It still gets the tag with its classes, `id`, `name` and test IDs.

A mask doesn’t change the comment, the page title and address, selectors and styles. [Check them separately](privacy.md#what-a-mask-hides).

### Capture a tooltip or a loading page

Open the tooltip and press **Alt+Shift+F**. Pinpeck freezes the picture and the positions of the elements and puts a thin frame around the page. Scripts of the site keep running underneath. Press the same keys or choose the hand to return to the live page.

To capture a page while it loads, reload it with the editor open and press **Alt+Shift+F** at the right moment.

## Edit on the page

![The margin above one button is dragged to 45 px, and the title of the next card is replaced. The panel lists both edits.](../assets/page-edit-en.png)

To show the result you want, change the page itself. With the comment tool, double-click a text. For other changes, select an element and click **Edit on page** (the pencil and ruler).

- **Text** · Double-click it and type. Enter applies the change, Shift+Enter starts a new line, Esc keeps the old text.
- **Size and spacing** · Choose **Size**, **Padding** or **Margin** and drag a handle. The arrow keys change the focused handle by 1 px, or by 10 px with Shift.
- **Order** · Drag the element or the **Move** button to another place among its neighbors in a row, a column or a grid. The arrow keys on **Move** do the same. An element can’t leave its container or stand at a free position.
- **Colors and type** · Use **Try styles** in the panel.

Only you see the edits. Pinpeck doesn’t change your files: save the note, and the agent makes the same changes in the code. A note can hold edits of several elements. **Page edits** in the panel lists them, and **×** takes one back.

The page returns to what it was when you save the note or close the editor. If the site draws an edited element again, Pinpeck puts the edit back. If the page doesn’t show a change, for example because its layout sets the width, Pinpeck takes the change back and says so.

Screenshots show the page with your edits. A mask doesn’t hide a text you typed: the agent gets it with the note.

## Show several states

Some problems show only when the page changes: a tab is switched, a menu opens, the next question replaces the first. One note can hold up to eight states of the page.

1. Select an element or an area, write the comment and click **Add a state**. The page responds to clicks again.
2. Bring the page to its next state. Pinpeck writes down what you do on the way.
3. Click **Capture state 2** or press **Alt+Shift+E**. For something that disappears when the pointer leaves, such as a tooltip, press **Alt+Shift+F**. Pinpeck selects the same element and takes the same kind of screenshots.
4. Write what should change here, or select something else. The numbered tiles open the other states.

**Save** keeps all the states as one note. Each has its own comment, selection, screenshots and edits on the page. While you bring the page to another state, it shows no edits. Recordings and attached files belong to the whole note.

**What changed** lists how the page differs from the previous state: which visible elements appeared, went away, moved, changed size or got another text, class or state, such as `aria-expanded` or `disabled`. The agent gets the same list. It holds up to 40 changes and doesn’t look inside web components, frames and drawings. If the previous page is no longer known, for example because the editor was closed in between, there is no list.

Of your actions, Pinpeck keeps clicks, keys such as Enter, new addresses without the values of their parameters, and the names of the fields you typed in. It doesn’t keep the text you type. If the page then shows that text, it is on the screenshot and in the list like any other words of the page.

A mask covers the label and texts of an element in its own state and in the actions and changes that lead to the next one. If they are still on the page there, mask them on that screenshot too.

All states come from one loaded page. If the site loads another page in between, the states you have stay in the draft of the first address.

**Capture an animation.** In a new note, select the area the animation moves through. With screenshots on and the page unfrozen, add any masks to the screenshot, then click **Capture animation**. The first state keeps your selection, screenshot and comment. Tiles 2–8 show seven frames. Open a tile to see the time in milliseconds in its comment. Check each frame before clicking **Save**. Masks stay in the same place, so cover the full path of anything private.

Pinpeck pauses CSS and Web Animations on the page and samples them from their start over one cycle of the longest animation. It restores playback after capture or **Cancel**. Drawing on a canvas and scripts that animate the page themselves can keep moving during capture.

## Copy to Figma

Select one or more elements, click the Figma button next to **Save** and paste on the Figma canvas with **Ctrl+V**. The fragment arrives as layers. Text stays editable. Colors, corners, shadows and pictures keep their look. An editor that takes SVG from the clipboard gets the same fragment as a drawing.

The copy leaves out form field values, page addresses, elements outside the selection and anything a mask covers. A picture that a mask covers even in part is left out as a whole. All other visible text is copied, so check it before you share the file.

Some things change on the way:

- Of several selected elements, the fragment takes the area around them, with its background and without what lies between them.
- Text set in a font that Figma doesn’t have looks different.
- Rows, columns and grids become auto layout. There are no components or styles.
- Lines end where they end on the page. For that, a paragraph with pictures or footnotes in its lines can arrive as several text layers.
- Text shadows and outlines can arrive as separate pictures. They stay in place when you edit the text. Pinpeck can mix solid colors against an opaque background. Blending over a photo may look different.
- A picture is missing if its site doesn’t let other sites read it or doesn’t answer in time.

If nothing was copied, the editor says why:

- **The page under the mask has changed since the screenshot.** Take a new screenshot and mask it again. A masked selection that never stops changing, such as a running timer, can’t be copied.
- **The selection can’t be converted.** Select a smaller part. A copy that takes longer than 30 seconds is stopped.

Figma doesn’t document the format it pastes. If pasting stops working after a Figma update, update Pinpeck.

## Work with saved notes

**Notes** lists the notes of the whole site, meaning the same protocol, host and port. Notes of the open page come first, and the others link to their pages. The number there and on the extension icon counts open notes. Drafts and resolved notes don’t count.

While the editor is open, elements with open notes have a small mark at the upper right corner. Point at it to read the comment or click it to open the note. A number means several notes on one element, and a click opens the newest. A note about a row or a card stays with it when the list is sorted or gets new rows. An element that Pinpeck can’t tell from similar ones has no mark. Marks never get into screenshots.

- **Show on page** · Finds the element of a note. If it is hidden, replaced or gone, Pinpeck says so instead of pointing at something else.
- **Edit** · Changes the note. The text can be corrected even when its element is gone.
- **Mark as resolved**, **Reopen**, **Delete** · An agent can do the same.

The agent’s answer stands under the note in the list and when you edit the note. A new answer replaces the previous one. When you change the comment, the answer shown with it goes away. An answer that arrives while you are editing stays.

## Keyboard shortcuts

| Keys                         | What they do                                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Alt+Shift+Q                  | Open the editor                                                                                                 |
| Alt+Shift+E                  | Switch between the page and the last tool, or capture the next state                                            |
| Alt+Shift+F                  | Freeze the page or return to the live one, or capture the next state frozen                                     |
| Ctrl+Enter                   | Save the note                                                                                                   |
| Ctrl+Z, Ctrl+Shift+Z         | Undo and redo the selection. In a comment with text they work on the text, and in **Edit on page** on the edits |
| Ctrl+click, Ctrl+drag        | Add or remove an element, add an area                                                                           |
| Arrow keys, Shift+arrow keys | Move the frame by 1 px or 10 px                                                                                 |
| Esc                          | Leave the current mode, then close the editor                                                                   |

On macOS, use ⌘ in place of Ctrl. The Alt+Shift shortcuts belong to Chrome: change them at `chrome://extensions/shortcuts`, or set them there if Chrome left one unassigned.
