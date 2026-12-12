# PackagingDefect Lab: web app

The web interface for PackagingDefect Lab. It has three pages:

- **Home (`/`)**: a 3D glass blister pack drawn with WebGL 2, what the project does, and the **Vérifier l’emballage de votre médicament** button.
- **Check (`/verifier`)**: a large glass capsule of beads (3D, real physics) beside the check panel. The panel offers **Photo** (upload a picture) and **Open check** (live camera). In live mode the capsule's green beads turn red while the camera sees a defect; with the detector, a red box also marks each defect inside the dashed square. Under the camera, the panel **Le modèle se trompe ? Apprenez-lui vos plaquettes** records what the camera sees with the right answer, for the next training run.
- **Result (`/resultat`)**: opens when you click **Analyser l’emballage**. It sends the photo to the FastAPI server (`../api`), then pills pour from the top of the screen over the verdict: **green** for *Emballage conforme*, **red** for *Emballage défectueux*. With the detector, red boxes mark the defects on the photo, and the verdict names them. If the verdict is wrong, **c’est conforme** / **c’est défectueux** records the photo with the right answer.

The recorded examples, the zip for Colab and the retraining steps are described in the main README, under *Teaching the model your own blister packs*. Which model the API uses (the EfficientNet-B0 classifier or the YOLO detector) is described there too, under *Choosing the model the API uses*. The web app works with both.

Stack: Next.js (App Router, Cache Components), TypeScript, Tailwind CSS v4, shadcn structure (`components/ui`), three.js with React Three Fiber (the capsule), matter.js (the pills).

## Run it

```bash
# 1. the API, from the project root (needs models/model_finetuned.pth and the Python requirements;
#    for the detector, models/detector.pt and requirements-detector.txt too)
uvicorn api.main:app --port 8000

# 2. the web app, from this folder
npm install
npm run dev        # http://localhost:3000
```

If the API runs at another address, set it in `web/.env.local`:

```
NEXT_PUBLIC_API_URL=http://localhost:8000
```

The API only accepts calls from `http://localhost:3000` by default. To allow other origins, set the `CORS_ORIGINS` environment variable on the API, as a comma-separated list.

## Files

| File | Role |
|------|------|
| `app/page.tsx` → `components/landing-page.tsx` | Home page (`/`). |
| `app/verifier/page.tsx` → `components/inspection-page.tsx` | Check page (`/verifier`): the capsule on the left, the panel on the right. This page is always dark, so the clear glass shows. |
| `app/resultat/page.tsx` → `components/result-page.tsx` | Result page (`/resultat`): runs the analysis and shows the verdict under the pouring pills, with the links to record the photo with the right answer. If you reload it, there is no photo any more, and it links back to `/verifier`. |
| `components/check-panel.tsx` | The two tabs, **Photo** and **Open check**, and the footer that names the model in use (read from `GET /health`). |
| `components/upload-panel.tsx` | Drag-and-drop, paste or file picker (JPG/PNG, 20 MB max), preview, and the **Analyser l’emballage** button. It is a React port of the original `index.html` / `index.js` / `style.css`. |
| `components/live-check.tsx` | The live camera mode. It sends frames to the API one at a time and smooths the verdict. Only the dashed square in the middle is sent, at most 512 px. Its panel records that square with the right answer. |
| `components/defect-boxes.tsx` | The red boxes around the defects the detector finds, on the result page and in the live view. The API gives each box as fractions of the picture (0 to 1), so the boxes follow the picture's size on screen. |
| `lib/pending-photo.ts` | Hands the chosen photo from `/verifier` to `/resultat`. It is kept in memory only. |
| `lib/predict.ts` | The `POST /predict` client (with the detector's boxes), the French names of the classes, and the list of defects found (`defectsFr`). |
| `lib/collect.ts` | The client of the `/collect` routes: record an example, undo the last one, read the counts, and the zip link. |
| `components/ui/glass-blister.tsx` | The home page's 3D blister. It is adapted from the *Glass Cube* component. |
| `components/ui/bead-capsule.tsx` | The glass bead capsule (*Bead Capsule* component, used as supplied). |
| `components/ui/pill-spill.tsx` | The pouring pills (*Pill Spill* component, used as supplied). |

Both supplied components carry one small change each, marked `PackagingDefect Lab:` in the code:

- **Bead capsule.** Next.js keeps a page you leave hidden instead of unmounting it (React `<Activity>`, part of Cache Components). The capsule pauses its drawing and physics while its page is hidden.
- **Pill spill.** A press on a link or a button always goes to that control, even when a pill lies over it.

## Colours of the verdict

| Verdict | Pills | Headline |
|---------|-------|----------|
| Conforme | `#1fbf75`, `#4fd08f`, `#93e2b8` | `#0f6e43` |
| Défectueux | `#e5484d`, `#ee6f72`, `#f39c9e` | `#b42328` |

The colours are set in `LOOK` in `components/result-page.tsx`.

With reduced motion (the system setting), the capsule only moves when you touch it, and the pills appear already settled instead of pouring.

## Glass blister props (home page)

| Prop | Default | Effect |
|------|---------|--------|
| `palette` | `"pharma"` | One of the ready colour sets: `pharma`, `fire`, `blue`, `violet`, `sunset`, `ocean`, `lavender`, `aurora`, `ice`. |
| `lightColors` / `glassColor` | from the palette | Your own tablet colours (left column to right) and glass colour. |
| `scanning` | `false` | A light sweeps along the tablets. |
| `verdict` | `null` | `"ok"` turns the tablets green, `"defect"` turns them red. |
| `centerX` | `0.5` | Where the blister sits across the frame (0 is the left edge, 1 the right edge). |
| `theme` | `"light"` | `"light"`, `"dark"`, or `"auto"` to follow the page. |
| `autoplay`, `interactive`, `wheelZoom` | `true` | Camera flight, drag/keyboard control, and wheel zoom. |

With reduced motion, the blister does not move, and the drawing only updates when something changes.
