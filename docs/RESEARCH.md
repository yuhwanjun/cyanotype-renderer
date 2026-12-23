# Cyanotype negatives: theory and implementation

English | [한국어](RESEARCH.ko.md)

The look comes less from the blue than from **how blocked light is recorded, non-linearly**. So the renderer follows the real order of events instead of tinting a finished image:

```
3D scene → UV optical density D → penumbra and time H → emulsion curve D(log H) → spectral colour → paper
```

## 1. Three meanings of "negative"

Cyanotype paper turns blue where light lands, so it is a negative material. The result depends on what lies on it.

| On the paper | Result | Mode |
|---|---|---|
| The object itself | White shadow on blue, as in Anna Atkins's algae [3] | `photogram` |
| The scene as a transparency | Reversed tones: bright turns blue | `negative` |
| An inverted film of the scene | Normal tones: bright stays white | `positive` |

## 2. Taken from the chemistry

- Ultraviolet reduces iron(III) to iron(II), which forms Prussian blue with ferricyanide [1, §3].
- With too much light, Prussian blue is reduced further to colourless **Prussian white** and the shadows pale. Air or hydrogen peroxide turns it blue again [1, §3].
- Ware describes the end point of a new cyanotype exposure as green high values, blue mid-tones and shadows reversed to a pale grey-blue [1, §7.4.7]. `coat / expose / wash` reproduces this sequence; `solarize` keeps the reversal in a finished print.

## 3. Film: ultraviolet density of objects

By Beer-Lambert, transmission is `T = 10^-D` and densities of overlapping objects add. Additive blending collects them in one pass without sorting.

- **solid**: with `h` the height above the paper, front faces add `+μh` and back faces `-μh`. The sum is exactly thickness × μ.
- **height moment**: adding `±μh²/2` as well gives `∫μh dh`, so one division yields the density-weighted mean height, which sets the penumbra.
- **shell**: the path through a thin sheet grows as `1/cosθ`, which brightens the rims.

Check: a sphere of radius 1 and μ = 1 measured 1.9996 at its centre (theory 2) and 1.592 at 0.6 from the centre (theory 1.6).

## 4. Exposure: penumbra and time

Under a light of angular diameter `α`, a point at height `h` casts a disc of radius `h·tan(α/2)`. The sun (0.5°) is sharp [1, §6.4.4]; a broad lamp is soft. Each point spreads its shadow evenly over its own disc, so total light is conserved: for 2°, 8° and 25° lights the total shadow was 1.000, 1.000 and 1.004 of the reference.

The paper is fixed to the screen, so accumulating over time needs no reprojection. Real-time mode decays exponentially; the printing process simply adds up.

## 5. Density: measured curves

Points come from the vector artwork of figures 7.1, 7.2 and 9.1 in *Cyanomicon* (reading error about ±0.01), joined by monotone cubic interpolation.

| Preset | Source | Character |
|---|---|---|
| `gelatin` | Herschel formula, gelatin-sized paper | Clean whites, high contrast, Dmax 1.42 |
| `herschel` | Herschel 1842 | Slight base tone, gentle shoulder |
| `newAcid` | New cyanotype, acid developed | Long scale, Dmax 1.56 |
| `newWater` | New cyanotype, water developed | Long toe, then a steep rise |
| `dichromate` | New cyanotype, 0.1% dichromate, water developed, 4× exposure | Density falls again past its peak |

The traditional process has an exposure scale of log 0.9 to 1.2, the new one 1.6 to 2.4 [1, §6.5]. Screen images do not fit that range, so the negative and positive modes apply the inverse of the curve, as correction curves for digital negatives do. `linearize: 0` turns this off.

## 6. Colour: spectra instead of a gradient

- The main band of Prussian blue is a charge-transfer transition: centre 1.68 eV, FWHM 0.80 eV for sample Ps [2, Table 1]. A weaker band lies near 400 nm [1, App. II.5].
- Kubelka-Munk turns pigment load into reflectance, integrated under D65 with fitted CIE 1931 colour matching functions [4]. The shift from cyan tints to navy shadows is a result, not a chosen palette.
- It is baked once into a 256×16 table, so it costs almost nothing per frame.
- Toning mixes pigments after the chemistry: alkali breaks Prussian blue down to yellow-brown iron hydroxide, and tannin turns that into a purplish-brown compound [1, §8.1-8.3].

## 7. Approximations and limits

Tuned by eye, not measured:

- relative strength of the 400 nm band; absorption of the sensitizer, iron hydroxide and iron tannate; surface reflection
- shape and strength of fibres, brush strokes, mottling and bleeding
- where over-exposure reversal starts and how deep it goes; process timing (minutes compressed to about 20 seconds)

Refraction, scattering and the difference between camera rays and light rays are not modelled. The output has not been calibrated against physical prints, so treat it as an artistic tool, not a proof.

## Sources

1. Mike Ware, *Cyanomicon: The History, Science and Art of Cyanotype* (2014). <https://www.mikeware.co.uk/downloads/-Cyanomicon.pdf>
2. arXiv:2307.03883 (2023), on the charge-transfer band of Prussian blue. <https://arxiv.org/abs/2307.03883>
3. Natural History Museum, London, on Anna Atkins. <https://www.nhm.ac.uk/discover/anna-atkins-cyanotypes-the-first-book-of-photographs>
4. Wyman, Sloan, Shirley, "Simple Analytic Approximations to the CIE XYZ Color Matching Functions", *JCGT* 2(2), 2013. Coefficients were not re-checked against the paper.
