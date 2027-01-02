# Design

Read this before interface work, and use the Frontend Design skill if it is installed.
Checks enforce the lines marked ✔ in new apps.

## Life log: Painted month

The month is the picture. Each day fills with the colors of what was done, in
proportion. Everything around it stays black, white and quiet.

- ✔ Colors live only in `src/tokens.css`.
- One color per kind of activity (watch, play, move, read, out, work, other), the same in
  light and dark, always with black text.
- Color means activity and nothing else. Buttons and messages are ink on paper.
- Color never carries meaning alone: days and entries also say it in words.
- Paper is true white or true black. Entries are full-width bands, not cards.
- One typeface, Familjen Grotesk, served by the app. Hierarchy comes from size, weight
  and space.
- ✔ No text below 13px.
- Tap targets are at least 44px. Every control shows focus and answers a press at once.
- Motion only answers an action, and is off when the device asks for less.
- Anything destructive can be undone, instead of asking "are you sure". The only
  questions are before closing a form with something typed in it, and before signing out
  while entries are not saved yet.
- Words are plain and in sentence case. A button and its result share a name: "Log",
  then "Logged". Errors say what to do next.

## Banned

- ✔ Gradients, blurred glass and glowing shadows
- Icon tiles on cards, rows of identical rounded cards, emoji as icons
- All-caps labels, one colored word in a heading, lines joined with middle dots

Before a screen is done, look at it at phone and desktop size, in light and dark, and
check it against Vercel's Web Interface Guidelines
(`github.com/vercel-labs/web-interface-guidelines`).
