# Binaire

Binaire is a web app that reads a binary puzzle from a photo and solves it. Other names for this puzzle are Takuzu and Binairo. The text in the app is in Dutch. All the work happens in the browser, and the photo stays on your device.

## How to use it

1. Select the grid size. The app accepts even sizes from 4×4 to 14×14.
2. Upload a photo or a screenshot of the puzzle.
3. If the app does not find the grid, drag the four handles to its corners.
4. Click one cell that shows a 0 and one cell that shows a 1. The app compares all other cells with these two.
5. Compare the result with your photo. Click a cell to correct it.
6. Click Oplossen (Dutch for "solve"), then go through the solution step by step.

The app tells you when a puzzle has no solution or more than one solution. The usual cause is a cell that the app read incorrectly.

## Run it on your computer

You need Node.js 22 or later.

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

| Command | Result |
| --- | --- |
| `npm test` | Runs the tests |
| `npm run lint` | Runs ESLint |
| `npm run build` | Builds the production version |

## How it works

- `lib/cv/loadOpenCV.ts` loads the image library OpenCV.js from the jsDelivr CDN at the first use. The browser makes sure that the file has the expected hash.
- `lib/cv/detectGrid.ts` finds the grid lines and makes the grid square.
- `lib/cv/classifyCells.ts` finds the digit in each cell and compares it with your two examples.
- `lib/solver/` fills in the cells that the rules force. A search then finds the remaining cells and looks for a second solution.

## Limits

- The full grid must be visible in the photo, on flat paper.
- The app reads the digits 0 and 1. It was not tested with other symbols or with digits that you write by hand.
- The app needs an internet connection to load OpenCV.js.
