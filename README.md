# PackagingDefect Lab

Automatic visual inspection of pharmaceutical blister packs with deep learning.
The model looks at the **whole blister pack** and answers **good** (conforming) or **defective**. It works from a photo or live from the camera ("Open check" in the web app).

The training labels come from the detection annotations of dataset version 4. An image with no defect box is **good**. An image with at least one box (broken_pill, crack_pill, color_mismatch, empty_pills or foreign_object) is **defective**.

- **Model:** EfficientNet-B0 pre-trained on ImageNet, trained in two steps (feature extraction, then fine-tuning)
- **Optional detector:** YOLO26s (Ultralytics) trained on the defect boxes. When `models/detector.pt` is present, the API uses it instead, and the web app draws a red box around each defect it finds.
- **Dataset:** Roboflow Universe, `sastra-qv7ma/blister_pack_28th_aug_2023`, version 4
- **Training:** Google Colab on a **T4 GPU** (never on the local machine)
- **Deployment:** FastAPI backend, Next.js web app and Streamlit webcam front end

## Project structure

```
PackagingDefect-Lab/
├── notebook/training.ipynb     Phase 1: training the classifier (Colab, T4)
├── notebook/diagnostics.ipynb  why the model fails on real photos (Colab, trains nothing)
├── notebook/train_yolo.ipynb   the YOLO defect detector (Colab, T4)
├── api/main.py                 FastAPI server
├── api/predict.py              model loading and inference (classifier or detector)
├── frontend/app.py             Streamlit live demo (webcam and upload)
├── web/                        Next.js web app: photo upload, live camera and result page (see web/README.md)
├── models/                     model_finetuned.pth; optionally detector.pt and detector.json
├── collected/                  examples recorded in the web app (created on first use, kept out of git)
├── requirements.txt            deployment dependencies
└── requirements-detector.txt   one more dependency for the detector (ultralytics)
```

## Phase 1: Training on Google Colab (T4 GPU)

1. Open [colab.research.google.com](https://colab.research.google.com) and choose **File → Upload notebook**. Select `notebook/training.ipynb`.
2. Choose **Runtime → Change runtime type → T4 GPU**. The first cell checks that a GPU is present and stops if there isn't one.
3. Add your Roboflow API key to **Colab Secrets** (the key icon in the left sidebar) under the name `ROBOFLOW_API_KEY`, and turn on notebook access. If no secret is set, the notebook asks for the key when it runs.
4. Run everything with **Runtime → Run all**. The notebook runs these steps:
   - It downloads the dataset and gives each whole image a label. In an object-detection dataset (version 4 is one), an image with no defect box is `good` and an image with at least one box is `defective`. In a classification dataset, the class folders are used.
   - **Camera-like copies** (`CAMERA_AUG = True`, the default): each training photo also gets 2 changed copies (`CAMERA_COPIES`). A copy can be farther away on a background, cut off, turned, held by fingers, in dim or warm light, blurred, low-resolution, noisy or heavily compressed. The defect boxes guide every change, so no defect is cut off or covered, and no defect is blurred past recognition. Validation and test photos stay untouched. Each epoch takes about 3 times longer.
   - **Section 2b (optional):** it adds the examples recorded in the web app. See [Teaching the model your own blister packs](#teaching-the-model-your-own-blister-packs).
   - It resizes images to 320×320 and applies ImageNet normalization. Train images also get random changes on the fly: crops, flips, rotation, colour changes and blur. The loss uses class weights to handle class imbalance.
   - **Baseline:** a small CNN trained from scratch (10 epochs).
   - **Step 1, feature extraction:** the backbone is frozen and only the classifier is trained (10 epochs, lr = 1e-3).
   - **Step 2, fine-tuning:** the last 3 blocks are unfrozen and trained (20 epochs, lr = 1e-5).
   - The checkpoint with the best validation Macro-F1 is kept.
   - **Test results:** Macro-F1, per-class recall, a confusion matrix, the comparison with the baseline, and FPS on the T4. With section 2b, the notebook also scores your own test examples on their own.
   - It saves `model_camera.pth`, downloads it to your computer and copies it to Google Drive under `MyDrive/PackagingDefect-Lab/`. With `CAMERA_AUG = False` (the earlier recipe), the file is `model_finetuned.pth`. Thanks to the new name, a run with the camera-like copies keeps the earlier `model_finetuned.pth` in Drive, so the diagnostics and the detector's comparison can still test it.
5. Copy the file into `models/`. The API reads `models/model_finetuned.pth` unless told otherwise: see [Choosing the model the API uses](#choosing-the-model-the-api-uses).

The settings (dataset version, epochs, learning rates, number of unfrozen blocks, camera-like copies) are in the configuration cell at the top of the notebook. The notebook uses dataset **version 4** (`VERSION = 4`).

## Diagnostics and the defect detector (Colab, T4)

Both notebooks are opened like `training.ipynb`: upload them in Colab, choose the T4 GPU and **Runtime → Run all**. They use the same `ROBOFLOW_API_KEY` secret, and they ask for access to Google Drive, where they keep their results in `MyDrive/PackagingDefect-Lab/`.

### `notebook/diagnostics.ipynb`: why the model fails on real photos

It trains nothing and takes about 5 minutes. It tests the classifier saved in Drive (`model_finetuned.pth`). If that file is not there, the notebook asks for it: choose `models/model_finetuned.pth`, and it keeps a copy in Drive for `train_yolo.ipynb`.

| Section | Question |
|---------|----------|
| Leaks | Are some test photos the same picture as a training photo, maybe flipped or re-saved? |
| Shortcuts | Can simple photo properties (colour, sharpness, size) guess good / defective without seeing a defect? |
| Test photos | Which defect types and sizes does the model miss? |
| Grad-CAM | Does the model look at the defect, or somewhere else? |
| Robustness | How does the score change when the test photos are blurred, farther away, cut off, turned, held by a finger, in dim light or of low quality? |
| Scale | Does a pack look more "defective" just because it is smaller in the picture? |

It ends with a **FINDINGS** block that sums up the answers. Its figures and tables are saved in `MyDrive/PackagingDefect-Lab/diagnostics/`.

### `notebook/train_yolo.ipynb`: a detector that finds the defects

The classifier only learns one word per photo, so it can latch on to something else, such as the size of the tablets. A detector learns from the boxes: it must find each defect itself, and it shows where the defect is.

1. It downloads dataset version 4 with its boxes and adds 2 camera-like copies of each training photo (the same changes as in `training.ipynb`; the boxes follow every change).
2. It trains **YOLO26s**, pretrained on COCO, for up to 80 epochs. Training stops early when validation stops improving for 20 epochs. The runs are saved in `MyDrive/PackagingDefect-Lab/yolo_runs/`: if Colab disconnects, **Run all** again and training continues where it stopped.
   - **How long:** on the free Colab T4, an epoch takes about 7 to 8 minutes, because Colab's 2 CPUs prepare the 21,174 training photos. 80 epochs would therefore take about 10 hours.
   - **Stopping early:** after about 15 epochs (2 hours), wait until the next epoch has started, stop the training cell, set `TRAIN = False` and **Run all**. The best epoch so far (`best.pt`) is then evaluated and saved. Setting `TRAIN = True` later continues the training.
3. It chooses the decision threshold on the validation photos. A pack is **defective** when at least one defect box scores at least that threshold.
4. It compares the detector with the classifiers it finds in Drive (`model_finetuned.pth`, and `model_camera.pth` if you trained it). Every model is scored on the same test photos, unchanged and in 13 phone-like conditions. The **COMPARISON** block sums up the results.
5. It saves `detector.pt` and `detector.json` (the threshold and the scores) to Drive and downloads them.

To compare models again without training, set `TRAIN = False`: the notebook evaluates the detector already in Drive.

## Phase 2: Deployment

```bash
pip install -r requirements.txt
pip install -r requirements-detector.txt            # only for the YOLO detector
uvicorn api.main:app --host 0.0.0.0 --port 8000     # terminal 1, run from the project root
streamlit run frontend/app.py                       # terminal 2
```

### API

| Method | Route      | Description |
|--------|------------|-------------|
| GET    | `/health`  | Device, the model in use (`kind`: `classifier` or `detector`, and its name), class names and the stored metrics |
| POST   | `/predict` | Takes an image file and returns the prediction as JSON |
| GET    | `/collect` | Number of recorded examples: `{"good": 12, "defective": 9}` |
| POST   | `/collect` | Records an image (`file`) with its answer (`label`: `good` or `defective`) and returns the counts |
| POST   | `/collect/undo` | Deletes the most recent recorded image and returns the counts |
| GET    | `/collect/zip` | Downloads every recorded image as `mes_exemples.zip` (`good/` and `defective/` folders) |

Example response from `/predict` with the classifier:

```json
{"label": "good", "confidence": 0.753, "is_defect": false,
 "probabilities": {"defective": 0.247, "good": 0.753}, "model": "EfficientNet-B0", "inference_ms": 46.2}
```

With the detector, the response has the same fields and two more:

```json
{"label": "defective", "confidence": 0.8615, "is_defect": true,
 "probabilities": {"defective": 0.8615, "good": 0.1385}, "defect_score": 0.82,
 "boxes": [{"label": "broken_pill", "confidence": 0.82, "box": [0.31, 0.42, 0.39, 0.51]}],
 "model": "YOLO26s", "inference_ms": 142.0}
```

- `boxes` lists the defects found, strongest first. `box` is `[x1, y1, x2, y2]`, as fractions of the photo's width and height (0 to 1).
- `defect_score` is the score of the strongest defect box.
- `probabilities.defective` is that score rescaled so that the detector's threshold reads as 0.5. The rule "defective from 50 %" therefore holds for both models, in the API and in the web app.

Interactive API documentation is served at `http://localhost:8000/docs`.

### Choosing the model the API uses

At start-up, the API prints the model it loaded, and `GET /health` reports it (`kind` and `model`).

- **By default**, it uses the detector if `models/detector.pt` exists, and the classifier `models/model_finetuned.pth` otherwise. Keep `detector.json` beside `detector.pt`: it holds the threshold chosen in the notebook.
- The detector needs Ultralytics (`pip install -r requirements-detector.txt`). If it is missing, the API prints a warning and uses the classifier.
- Three environment variables change the choice. Relative paths start from the project root, where the API runs.

| Variable | Default | Effect |
|----------|---------|--------|
| `MODEL_KIND` | `auto` | `classifier` or `detector` forces one kind; `auto` follows the rule above. With `detector`, the API does not start if Ultralytics is missing. |
| `MODEL_PATH` | `models/model_finetuned.pth` | The classifier file. |
| `DETECTOR_PATH` | `models/detector.pt` | The detector file. Its `.json` file is read beside it. |

For example, to try `model_camera.pth` in PowerShell without replacing anything in `models/`:

```powershell
$env:MODEL_KIND = "classifier"                 # only needed when models/detector.pt exists
$env:MODEL_PATH = "models/model_camera.pth"
uvicorn api.main:app --port 8000
```

The variables last until that terminal is closed. `Remove-Item Env:MODEL_KIND, Env:MODEL_PATH` removes them sooner.

**Going back.** The notebooks never write into `models/`: you copy files there yourself. To return to the classifier after trying the detector, remove or rename `models/detector.pt` (or set `MODEL_KIND=classifier`), then restart the API.

### Web app

The `web/` folder holds a Next.js interface with three pages. The home page shows a 3D glass blister pack. The check page (`/verifier`) shows a glass capsule of beads and offers two modes, both connected to `POST /predict`:

- **Photo**: upload one image. Clicking **Analyser l’emballage** opens the result page (`/resultat`), where pills pour from the top of the screen, green if the packaging is conforming and red if it is defective.
- **Open check**: the camera films the blister pack, and each frame is analysed live. Only the dashed square in the middle of the picture is analysed.

With the detector, both modes also draw a red box around each defect found: on the photo of the result page, which then names the defects, and inside the dashed square in live mode. The footer of the check panel names the model in use.

Both modes can also record examples for the next training run (see the next section).

```bash
cd web
npm install
npm run dev        # http://localhost:3000, with the API running on port 8000
```

## Teaching the model your own blister packs

The model has only seen the dataset's photos: their blister packs, their lighting, their camera. On your own blister packs and webcam it can be wrong, and a score near 50 % means it hesitates. To fix this, record examples in the web app and train again:

1. On `/verifier`, choose **Open check** and open the camera. Then open the panel **Le modèle se trompe ? Apprenez-lui vos plaquettes**.
2. Hold a blister pack in the dashed square, with the tablets facing the camera and the printed side towards you. Click **✓ Conforme** or **✗ Défectueuse**; after a click, Space records another image with the same answer.
   - Move the pack between two images, and use several packs.
   - Aim for about 50 images of each kind.
   - For defective examples, use a started pack (empty cavities) or a broken tablet.
3. When the result page gets a photo wrong, click **c'est conforme** or **c'est défectueux** under the verdict to record it with the right answer.
4. Click **Télécharger le zip pour Colab** to get `mes_exemples.zip`.
5. In Colab, upload the current `notebook/training.ipynb` and run everything (see Phase 1). Section **2b** asks for `mes_exemples.zip`; choosing Cancel trains on the dataset alone.
6. Copy the new model into `models/` and restart the API. With `CAMERA_AUG = True` the file is `model_camera.pth`: see [Choosing the model the API uses](#choosing-the-model-the-api-uses).

**Record both kinds with the same camera and in the same place.** If only the conforming examples came from your camera, the model could learn "this desk means conforming" instead of looking at the tablets.

**Your examples train the classifier only.** They have no defect boxes, and the detector learns from boxes. While `models/detector.pt` is in use, a classifier trained on your examples only answers if the API runs with `MODEL_KIND=classifier`.

**Where the images go.** The API saves them as JPEG in `collected/good/` and `collected/defective/`, at most 1024 px. A camera image holds only the dashed square, at most 512 px. Set `COLLECT_DIR` to store them somewhere else. The images are personal photos, so `.gitignore` keeps `collected/` out of git.

**What section 2b does:**
- **Split.** It splits each kind into about 70 % train, 15 % validation and 15 % test.
- **Repetition.** It shows each of your training images 3 times per epoch (`EXTRA_REPEAT`), because your examples are few next to the dataset.
- **Separate score.** After the test evaluation, it scores your own test examples on their own.
- **Checkpoint.** It stores the number of examples used (`my_examples`) and that score (`my_examples_test_macro_f1`).

## Evaluation

### Current model: good / defective

The model classifies the whole image of the blister pack. In dataset version 4, an image with no defect box counts as **good**, and an image with at least one defect box counts as **defective**.

| Model                       | Test Macro-F1 |
|-----------------------------|---------------|
| Baseline CNN                | 0.576         |
| EfficientNet-B0 fine-tuned  | **0.847**     |

Fine-tuning improves Macro-F1 by **+0.271**. The notebook prints the recall of each class and the confusion matrix at the end of the run.

### Detector

`train_yolo.ipynb` prints the detector's test scores: the mAP50 of its boxes, and the Macro-F1 of its good / defective decision. Both are stored in `detector.json`, and `/health` reports the Macro-F1.

### Previous model, kept for reference

A 5-class classifier on cropped defects. It could not say "good", which is why the project moved to the binary model above. Its file is kept as `models/model_finetuned_5classes_old.pth`.

Dataset version 4 is an object-detection dataset with **5 defect classes** and **no "good" class**: `broken_pill`, `color_mismatch`, `crack_pill`, `empty_pills`, `foreign_object`. The model classifies the cropped cavities. The test set has 177 crops.

| Model                       | Test Macro-F1 | broken_pill | color_mismatch | crack_pill | empty_pills | foreign_object |
|-----------------------------|---------------|-------------|----------------|------------|-------------|----------------|
| Baseline CNN                | 0.701         | 0.636       | 0.913          | 0.810      | 0.590       | 0.588          |
| EfficientNet-B0 fine-tuned  | **0.870**     | 0.848       | 0.978          | 0.929      | 0.744       | 0.882          |

The per-class columns are recall. Fine-tuning improves Macro-F1 by **+0.169** and raises recall on every class. Test accuracy is 0.881.

Macro-F1 is the main metric because it gives each class equal weight, so imbalanced classes don't skew it. Recall per class measures how many defects of each type are caught.

## Notes

- **Photos unlike the dataset.** Other blister packs, a webcam, internet photos or the printed back of a pack are new to the model. Its answers on them are less reliable, even when the photo looks clear to a person. Recording your own examples and training again is the fix (see above).
- **Opaque blister packs.** In every dataset image, the tablets show through clear plastic, and the defect classes are all about the tablets. On a pack with aluminium on both sides (alu-alu), the tablets cannot be seen, so the model cannot judge them. Recorded examples can still teach it defects you can see from outside, such as empty cavities or torn foil.
- **Two different speeds.** The notebook measures the model alone on the T4. The live demo runs on the local machine, and every frame makes an HTTP round trip, so the demo's speed depends on that machine's CPU or GPU.
- **Object-detection datasets.** Dataset version 4 has defect boxes, not image labels. The notebook turns the boxes into a label for the whole image (no box: good; at least one box: defective). The classifier therefore answers for the whole blister pack, but it does not say where the defect is. The YOLO detector (`notebook/train_yolo.ipynb`) learns from the boxes themselves and shows where each defect is.
