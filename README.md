<p align="center">
  <picture>
    <img src="imagens/difase-branco-trim.png" alt="DIFASE — Diffusion Interface for Analysis, Synthesis & Exploration" width="440">
  </picture>
</p>

<p align="center">
  An interactive scientific showcase for probabilistic modeling of neural signals.
</p>

---

## About DIFASE

**DIFASE** is an interactive platform developed as part of an **ongoing master's research project in Electrical Engineering** by **Ana Luiza S. Tavares**.

The research investigates whether **conditional diffusion models** can represent the probability distribution of electroencephalographic (EEG) activity before epileptic seizures, and whether that representation distinguishes the pre-ictal period from a distant pre-seizure baseline. The platform serves as a digital showcase for the project's scientific questions, methodological foundations, research data and findings as they become available.

Rather than acting as a clinical application or a portal for running a trained diffusion network, DIFASE emphasizes **accessible, interactive explanations of the research process**, from exploring electrophysiological recordings to understanding generative diffusion models and their architecture.

> **Research in progress.** The platform presents implemented educational demonstrations and data-exploration features alongside methods being investigated. It does not claim completed experiments, validated seizure predictions or clinical diagnostic capability.

## Research focus

No single EEG marker reliably announces an epileptic seizure. The research asks whether the **multivariate probability distribution** of EEG recorded before a seizure differs, in a reproducible way, from EEG recorded far from it, and whether a diffusion model can learn that difference.

The study uses the **CHB-MIT Scalp EEG Database**. A conditional diffusion model, adapted from Vetter, Macke and Gao (2024), learns

$$
p_{\theta}(x \mid \text{state}), \qquad x \in \mathbb{R}^{C \times L}
$$

from short multichannel EEG windows ($C$ channels, $L$ samples), for two states: a **distant pre-seizure baseline** and the **pre-ictal** period.

1. **Generative validity.** The model must first generate EEG whose temporal, spectral and multichannel statistics match real recordings.
2. **Probabilistic discrimination.** For each new window, the generative score
   $$S(x) = \log p_{\theta}(x \mid \text{pre-ictal}) - \log p_{\theta}(x \mid \text{baseline})$$
   measures which learned distribution explains it better. The difference must hold on seizures the model never saw.

**Future interest — temporal dynamics.** If that evidence holds, a future direction is to follow $S$ along $\tau$, the time remaining until seizure onset, and see whether it changes gradually, abruptly or not at all.

The diffusion step $t$ and the time to onset $\tau$ are different variables. A likelihood is not a clinical risk. These are **research objectives**, not claims that a trained or validated model is available on this website.

## Explore the platform

DIFASE currently includes **three interactive modules**:

| Module | What you can explore |
| --- | --- |
| **EEG Data Explorer** | Navigate a CHB-MIT seizure excerpt, switch between pre-filtered frequency bands, and compare the power spectral density (PSD) and a frequency-specific scalp map before, during and after the seizure. |
| **Diffusion Playground** | Interactively examine the forward diffusion process, control diffusion timesteps and noise settings, and animate the progressive corruption of a signal. |
| **Architecture Explorer** | Follow an interactive DDPM architecture diagram, zoom into individual stages, take a guided tour, and highlight the choices that distinguish the approach of Vetter et al. from a conventional DDPM (correlated noise, long convolutions, channel mixing). |

The website is deliberately a **scientific communication and visualization platform**, not an inference service. The diffusion animations illustrate model principles; the Architecture Explorer is an educational interpretation of the published methodology, not a computational graph exported from a trained project model.

Additional research-oriented modules will be introduced as the project develops and experimental evidence becomes available.

## EEG reference recording

The EEG Data Explorer shows one excerpt from the **CHB-MIT Scalp EEG Database v1.0.0** (Children's Hospital Boston and MIT, distributed by PhysioNet), the dataset used in the research:

- record **chb01_03** (subject chb01), 10 minutes from 2696 s to 3296 s of the file;
- the expert-annotated seizure at **2996–3036 s** (05:00–05:40 in the viewer): five minutes before onset, the 40-second seizure, and four minutes and twenty seconds after it;
- **18 bipolar channels** of the 10–20 system (FP1-F7 … CZ-PZ), **256 Hz**, amplitudes in **µV**.

The record was chosen among the chb01 seizures outside the research's locked test span (s01–s05) using the recording QC tables: no flat or saturated channels, the sharpest onset and the largest ictal/pre-onset amplitude ratio.

All processing happens offline in [`prepare_recording.py`](prepare_recording.py); the browser only draws precomputed data:

- zero-phase Butterworth band-pass 0.5–100 Hz (order 4) on the whole one-hour file. The research pipeline uses 0.5–45 Hz; the website keeps up to 100 Hz so the fast ictal activity stays visible;
- a 1 Hz-wide zero-phase notch at the 60 Hz mains line, and narrow (0.15 Hz) notches at 16, 32, 44, 48, 64, 76, 80, 96 and 112 Hz, the strongest lines of a non-physiological 4 Hz instrumentation comb in this file. The broad dip around 60 Hz in the spectrum is already present in the raw recording;
- one pre-filtered copy per band (delta 0.5–4, theta 4–8, alpha 8–13, beta 13–30, low gamma 30–45, high gamma 45–100 Hz), filtered on the whole file before cutting the excerpt and stored as int16 at 64–256 Hz;
- Welch PSD, relative band power and mean spectral frequency per channel for *before onset*, *seizure*, *after seizure* and the whole excerpt.

To rebuild the data (numpy and scipy required):

```bash
python prepare_recording.py --edf /path/to/chbmit/chb01/chb01_03.edf --onset 2996 --offset 3036 --before 300 --after 260 --out data/chbmit
```

Files in `data/chbmit/`: `manifest.json` plus one `<band>.i16` per band; the matching `.js` files are base64 copies used when `index.html` is opened directly from disk (`file://`). The scalp map places each bipolar channel midway between its two electrodes and **does not perform cortical source localization**.

**Data provenance and license:** [CHB-MIT Scalp EEG Database](https://physionet.org/content/chbmit/1.0.0/), Open Data Commons Attribution License v1.0. Please cite Shoeb, A. (2009), *Application of machine learning to epileptic seizure onset detection and treatment*, PhD thesis, MIT; and Goldberger, A. et al. (2000), PhysioBank, PhysioToolkit, and PhysioNet, *Circulation* 101(23):e215–e220.

## Scientific foundation

The following publication is the principal architectural reference for the diffusion-model explanation:

> Vetter, J., Macke, J. H., & Gao, R. (2024). *Generating realistic neurophysiological time series with denoising diffusion probabilistic models.* **Patterns, 5**, 101047. https://doi.org/10.1016/j.patter.2024.101047

- **Paper:** [Patterns — Vetter et al. (2024)](https://doi.org/10.1016/j.patter.2024.101047)
- **Original implementation:** [mackelab/neural_timeseries_diffusion](https://github.com/mackelab/neural_timeseries_diffusion)

DIFASE highlights the distinctions between standard DDPM components and methodological choices discussed by Vetter et al., including correlated noise based on an Ornstein–Uhlenbeck process, structured long-range convolutions, and channel-mixing strategies. **The model in the reference paper should not be confused with a trained, seizure-conditioned model from the ongoing thesis.**

## Research directions

The ongoing study is organized around connected methodological questions:

1. **Characterizing pre-ictal EEG:** investigate temporal, spectral and multichannel features as seizure onset approaches.
2. **Probabilistic generative modeling:** study diffusion-based representations of EEG distributions conditioned on time to seizure.
3. **Model evaluation and interpretation:** compare real and synthetic data, assess time-related structure, and examine controlled surrogate-data analyses.
4. **Scientific communication:** publish reproducible visualizations and research findings through DIFASE as they are established.

The scope, implementation and reported evidence will evolve as the master's research progresses.

## Technology

The current website is a static frontend developed with **HTML, CSS and JavaScript**, with interactive visualizations, scroll-based motion and responsive layouts. It does not require a deployed Python backend, a GPU or trained model weights for its existing modules.

### Run locally

Clone the repository and serve the directory containing `index.html`:

```bash
git clone https://github.com/YOUR-USERNAME/difase.git
cd difase
python -m http.server 8000
```

Then open **http://localhost:8000**.

Replace `YOUR-USERNAME` with your GitHub username. The website can also be deployed through **GitHub Pages** using the repository's root directory as the publication source. Confirm all data are eligible for public distribution **before** enabling a public deployment.

The Codec Pro and Helveticish font families are used when available, with system-font fallbacks. No proprietary font files are included.

## Author & scientific coordination

**Author**  
**[Ana Luiza S. Tavares](https://scholar.google.com/citations?user=ErRINMEAAAAJ&hl=pt-BR)**  
*M.Sc. student in Electrical Engineering | B.Sc. in Biotechnology*


**Scientific coordination**

- **[Professor Bruno Duarte Gomes, PhD](https://www.researchgate.net/profile/Bruno-Gomes-30)**
- **[Professor Eduardo Coelho Cerqueira, PhD](https://scholar.google.com/citations?user=6Oexn7IAAAAJ&hl=pt-BR&oi=ao)**

## Institutional context

<p align="center">
  <img src="/imagens/logos-institucionais.png" alt="Institutional logos associated with the DIFASE research project" width="880">
</p>

---

<p align="center"><sub>DIFASE · Ongoing scientific research · 2026</sub></p>
