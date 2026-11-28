# MOSS Studio

Web studio for [MOSS-Image](https://huggingface.co/OpenMOSS-Team/MOSS-Image-SFT). Give it any **product, place or person** photo and it will:

- **Styles**: generate preset style variations and social posts (studio packshot, lifestyle, luxury, flat lay, golden hour, neon night, pro headshot, magazine cover, travel poster…). Every style card shows a real MOSS sample made from the bundled sample photo. Post styles render a headline.
- **Edit Mode**: draw, move and resize bounding boxes on the photo, write a prompt per box (object, character, or exact text), and generate:
  - **Guided edit**: MOSS Image Edit applies every box prompt in one pass. With **Only change inside the boxes** (default), generation starts from your photo and only the boxes are re-generated, with soft edges, inside the sampler (`SetLatentNoiseMask` + `DifferentialDiffusion`). Nothing is cut out and pasted back.
  - **Layout recompose**: boxes become a MOSS layout JSON (`abs_centralized`, `yxyx`). With *Only change inside the boxes* the layout is painted into your photo at the exact box positions; this needs no Edit node. Without it you get a brand-new image that follows your boxes.
- **Output size**: *Match photo* (default), *Style default*, or a fixed 1:1 / 4:5 / 3:4 / 2:3 / 9:16 / 4:3 / 3:2 / 16:9, at 0.5–2 MP. Sides are multiples of 16, between 512 and 2048. You can also use a fixed or random seed.
- **Viewer**: click any result for a full-size view (click toggles 100%, ← → to step, C compares with the source photo), with download, **Restore settings**, *Use as source*, and every parameter used.
- **Gallery**: every image is kept in this browser (IndexedDB) with search, filters, multi-select delete and the viewer.
- **Provenance + drag-to-restore**: every PNG carries:
  - an **invisible watermark**: a 64-bit payload with an id and CRC, embedded by QIM in mid-frequency DCT coefficients of each 8×8 block, about 46 dB PSNR. It survives PNG round-trips, noise and JPEG re-saves at the same size;
  - **settings JSON**: an iTXt `moss-studio` chunk;
  - an **XMP** packet with IPTC `DigitalSourceType` = `trainedAlgorithmicMedia` (or `compositeWithTrainedAlgorithmicMedia` for photo edits), the label platforms use for AI imagery;
  - ComfyUI's own `prompt`/`workflow` chunks.

  **Drop any image made here back onto the app** and every setting is restored: mode, subject, style, boxes, prompts, aspect, resolution, seed and backend parameters. The source photo comes back too if it is in the gallery. If the metadata was stripped (screenshot, JPEG re-save), the watermark is read from the pixels and the settings are looked up in the gallery.
  - C2PA is not used. A C2PA manifest has to be signed with an X.509 certificate and key, which a static, client-only site cannot hold safely. A self-signed manifest would show as untrusted.

Live: **https://sanketc001.github.io/moss-studio/**

## Backends

The site is static (GitHub Pages). The browser calls whichever backend you choose in **⚙ Settings**:

| Backend | Styles from your photo | Guided edit | Layout into photo | Layout (new image) |
|---|---|---|---|---|
| **Demo** (default) | mock | mock | mock | mock |
| **ComfyUI** (self-hosted, MOSS-Image + MOSS Image Edit) | ✅ | ✅ | ✅ | ✅ |
| **ComfyUI** without the Edit patch | text description only | – | ✅ | ✅ |
| **fal.ai** (`fal-ai/moss-image`) | text description only | – | – | ✅ |

Demo mode needs no GPU, so you can try every flow on the hosted site.

### ComfyUI setup

1. Use a ComfyUI version with native MOSS-Image support. Put these models in place (the filenames can be changed in Settings):
   - `models/diffusion_models/moss_image_sft_int8_convrot.safetensors`
   - `models/text_encoders/qwen3.5_9b_w4a8_gptq.safetensors` (Qwen3.5-9B, loaded as CLIP type `moss_image`)
   - `models/vae/flux2-vae.safetensors`
2. Photo edits (styles from your photo, and guided edit) also need the community [ComfyUI-Moss-Image-Edit](https://github.com/Chenkin-x/ComfyUI-Moss-Image-Edit) node, which provides `ApplyMossImageEdit`. Install it into `custom_nodes/`. Then put the [chinoll/Moss-Image-Edit](https://huggingface.co/chinoll/Moss-Image-Edit) `adapter_model.safetensors` in `models/model_patches/moss_image_edit.safetensors`.
3. Allow this site's origin through CORS when you launch ComfyUI:
   ```bash
   python main.py --enable-cors-header "https://sanketc001.github.io"
   # local dev: --enable-cors-header "*"
   ```
   - If your ComfyUI is upstream `master` past v0.42.3 (it includes the MOSS rope-scaling change, #17172), the plugin fails with `'MOSSImage' object has no attribute 'pe_embedder'`. Fix: in the plugin's `native_edit.py`, compute the reference positions with `comfy.ldm.flux.math.rope` instead of `model.pe_embedder`. The math is the same at scale 1.0.
4. In Settings, pick **ComfyUI**. The app detects the Edit node automatically; **Test connection** shows what it found. Chrome may ask you to allow local network access; accept it. Safari blocks calls from an https page to `http://localhost`, so use Chrome, Edge or Firefox, or run the app locally.

Graphs that are sent:
- **Text-to-image / layout:** `UNETLoader → CLIPTextEncode → EmptyFlux2LatentImage → SkipLayerGuidanceDiTSimple(22) → KSampler(euler/simple, 25 steps, cfg 2.5) → SaveImage`
- **Edit:** adds `ModelPatchLoader + LoadImage → ApplyMossImageEdit` (30 steps, cfg 4, euler/normal), matching the plugin's reference workflow.
- **Only inside the boxes:** the photo goes through `ImageScale → VAEEncode → SetLatentNoiseMask` (soft box mask, uploaded as a PNG) and becomes the starting latent. `DifferentialDiffusion` is added to the model.

Outputs are also saved in ComfyUI under `output/moss-studio/`.

### fal.ai

Paste your key in Settings. It is stored only in your browser's localStorage and is sent only to `fal.run`. When you send your own layout JSON, the app sets `enable_prompt_expansion: false`.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173/moss-studio/
npm test           # layout math, ComfyUI graphs, prompts, watermark + PNG metadata
npm run build
```

## CI/CD

`.github/workflows/ci-cd.yml` runs on every PR and every push to `main`: typecheck → tests → build. Pushes to `main` then deploy `dist/` to GitHub Pages through `actions/deploy-pages`.

## Layout JSON reference

```json
{
  "summary": { "caption": "Bold social ad poster featuring a green perfume bottle", "meta": ["poster"] },
  "items": [
    { "label": "text", "caption": "large bold headline", "text": "NEW DROP", "bbox": [-389, -289, -241, 289] },
    { "label": "object", "caption": "a green glass perfume bottle", "bbox": [-191, -241, 381, 241] }
  ],
  "bbox_coord_space": "abs_centralized",
  "bbox_format": "yxyx"
}
```

The bbox is `[y_min, x_min, y_max, x_max]`, in pixels, with the origin at the canvas centre. The conversion is in `src/lib/layout.ts` and matches ComfyUI's `MOSSImageLayoutPrompt`.
