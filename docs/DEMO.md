# Demo script and manual smoke list

## A 90-second demo

Record with any screen recorder (two browser windows side by side, one signed in as each person).
Keep it short; GIF or MP4 both work for the README.

1. **Sign up** as Ada in window A. Create a document; type a heading, a bold line and a bullet.
2. **Share.** Click Share, add Grace (sign Grace up in window B first), choose "Can edit".
3. **Open it as Grace** from her dashboard. Point out the avatar and the labelled cursor.
4. **Type in both windows at once.** Both texts survive; the "Saved" indicator settles.
5. **Offline.** In window B open DevTools, Network, Offline. Type. The indicator says "Offline. Changes
   will sync when you reconnect". Go back online; the edits appear in window A.
6. **Lock it.** In A change Grace to "Can view". Her editor locks without a reload.
7. **History.** Close both windows' document, reopen, type a new line, open History, preview the
   earlier version, Restore. The line disappears for everyone; "Before a restore" appears in the list.

Save the result as `docs/demo.gif` and link it from the README.

## Manual smoke list for the editor

The end-to-end tests cover headings, bold, lists and persistence. Check the rest by hand once:

- [ ] Italic, underline, strikethrough (toolbar and `Ctrl/Cmd+I`, `U`)
- [ ] Font size and text color; highlight color; clear each back to default
- [ ] Heading 2 and 3; alignment left, center, right, justify
- [ ] Numbered list; quote; horizontal rule
- [ ] Link: `Ctrl/Cmd+K`, a web address and an email; `javascript:alert(1)` is refused
- [ ] Table: insert; add and delete rows and columns; delete the table; drag a column edge
- [ ] Image: upload (with `CLOUDINARY_URL` set), paste one, drop one, insert by `https://` link
- [ ] Undo and redo (and that each person only undoes their own changes)
- [ ] The word count updates as you type
- [ ] A view-only person sees links they can follow and no toolbar
- [ ] Narrow window: the toolbar wraps and the page does not scroll sideways
