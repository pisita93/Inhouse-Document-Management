# Design system

The look comes from the owner's Personal Standard Design System. `client/src/styles/theme.css` is a copy of its variables and the only file with colours in it; `tokens.css` gives them the app's names by purpose. When the standard changes, copy its variables into `theme.css` again and run `client/src/styles/tokens.test.ts`, which checks the contrast.

## Rules

- **Black is the command.** At most one black (`primary`) button is on the screen, the menu included. A dialog counts as its own screen.
- **Cream is what is selected**, or an ordinary button, never decoration. The current item in the menu and selected rows also have a blue mark at the left.
- **Blue points** to where you are: current item or tab, focus, progress. Links are blue and underlined. Document names in the list are links in the text colour, underlined under the mouse.
- **Orange, green, yellow and red** only with their meaning (look here, done, careful, wrong), always with a word.
- **Few frames:** white cards with a thin line on light grey, no shadow. Only what floats has a shadow: dialogs, the filter panel, suggestions, the bar for selected documents.
- **Kinds of files are letters**, not colours: PDF, DOC, XLS, PPT, TXT, IMG, AUD, VID, FILE.
- **Text** is at least 13 px, without negative letter spacing: it makes Thai vowels and tone marks collide. A document name has a line height of at least 1.4.
- **Tables on a phone** become rows of a name with its values below. Their elements have explicit `role`s, because a changed `display` takes away the table's meaning for screen readers.
- **Touch:** controls are 48 px high below 768 px and 44 px on wider touch screens.

## Buttons

| Variant          | For                                                           |
| ---------------- | ------------------------------------------------------------- |
| `primary`        | The one thing this page is for                                |
| `secondary`      | Everything else that does something                           |
| `outline`        | Cancel, and the menu's Upload beside a page's own main button |
| `ghost`          | Small icon buttons in rows, Clear, Close                      |
| `danger-outline` | Opens the question before deleting                            |
| `danger-ghost`   | The same as a small icon in a row                             |
| `danger`         | Deletes, in the dialog                                        |

## Tokens

| Token                                                       | For                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------- |
| `--dms-bg`, `--dms-surface`                                 | The page; cards, header, menu                            |
| `--dms-surface-sunk`                                        | Fields, table head, tags, file badges                    |
| `--dms-surface-hover`, `--dms-selected`                     | Under the mouse; selected                                |
| `--dms-line`, `--dms-line-strong`                           | Lines between things; borders of fields and buttons      |
| `--dms-ink`, `-soft`, `-faint`                              | Text; second in importance; hints                        |
| `--dms-ink-disabled`                                        | Only what can't be used: it is too light for other text  |
| `--dms-primary`, `--dms-secondary` (with `-hover`, `on-…`)  | Buttons                                                  |
| `--dms-pointer`, `--dms-link`                               | Where you are; links                                     |
| `--dms-highlight`, `-ok`, `-warn`, `-danger` (with `-tint`) | Meaning, text on its tint                                |
| `--dms-text-xs`, `-sm`, `-ui`, `-md`, `-lg`, `-xl`          | Hints; tables; buttons and fields; text; headings; title |
| `--dms-radius-xs`, `-sm`, `--dms-radius`, `-card`, `-lg`    | Tags; badges; buttons and fields; cards; dialogs         |
| `--dms-z-sticky`, `-dropdown`, `-modal`, `-top`             | The only layers there are                                |

## Easy to use

- **One step at a time.** Upload shows only the two ways to add a file. The details come once there is a file.
- **The buttons of a long form are always in view:** `.dms-form-actions`, with `onFocus={showWholeField}` on the form so that they never cover the field in use.
- **Nothing twice.** The filter panel leaves out the filters that the page shows beside its button.
- **A file is shown by its letters** (`FileBadge`: PDF, XLS) wherever it is in a list. `FileTypeIcon` is for a large empty area only.
- **Figures, dates and sizes are mono**, words are not, also in the same place ("None yet").
- **A rule is told before it is broken:** as the hint of its field, not only as an error.
- **A table of settings has `settings-table`:** on a phone a row becomes a name with its values below, and the row being edited gets the whole width.

## Different from the standard on purpose

- Corners are rounder (6, 8, 10, 16 and 20 px), chosen by the owner for this app on 2026-12-24.
- Fonts come from the app, because the network may have no internet, and IBM Plex Sans comes before IBM Plex Sans Thai: of the Thai family only the Thai letters are loaded.
- A phone has a bottom bar and not a drawer. The side menu starts at 1024 px and not 960.
