# Study Application

Paste notes on any subject, practise them in several ways, and see which way helps you remember.

## Use it

Download the repository and double-click `index.html`. There is nothing to install, and it works offline.

## Adding notes

Paste text or drop in a `.txt`, `.md`, `.csv` or `.tsv` file. Cards appear as you type, and any line that can't be used is listed.

| Write | Example |
| --- | --- |
| Term and definition | `Osmosis: water moving across a membrane` |
| Two sides with `=` or `-` | `perro = dog` |
| Question and answer | `When did World War I begin? 1914` |
| Fill in the blank | `The {{mitochondria}} produce most of a cell's energy` |
| Longer answers | `Q: …` then `A: …` on the next line |
| Copied from a spreadsheet or Quizlet | Two columns separated by a tab |

## How it helps you study

- **Five kinds of practice:** flashcards, typing the answer, multiple choice, explaining in your own words, and listening. Turn on the ones you want.
- **Learns what works for you:** each method is scored by whether you still remember a card at least 12 hours later. The mix then leans towards the better ones. These scores are a guide, not a controlled experiment.
- **Spaced review:** cards you know come back after longer and longer gaps. Cards you miss come back in the same session.

Shortcuts: Space shows the answer, and number keys pick an option or rating.

## Your data

Everything stays in your browser. Clearing browser data deletes it, so use **Download backup** on the home page, and **Restore backup** to move to another device.

## Development

- `core.js`: reading notes, checking answers, scheduling and scoring (no page access)
- `app.js`: screens and saving
- `tests/`: run with `npm test` (Node 20 or later)
