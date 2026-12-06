# Font licenses

Every font file in this folder is listed here.
All are under the SIL Open Font License 1.1, and the full license text for each family sits beside it.

| File | Family | Source | License | Notes |
|---|---|---|---|---|
| `RozhaOne-Regular.ttf` | Rozha One 400 | https://github.com/google/fonts/tree/main/ofl/rozhaone | SIL OFL 1.1, `RozhaOne-OFL.txt` | Unmodified. Copyright (c) 2014, Indian Type Foundry. |
| `AnekDevanagari-Bold.ttf` | Anek Devanagari 700 | https://github.com/google/fonts/tree/main/ofl/anekdevanagari | SIL OFL 1.1, `AnekDevanagari-OFL.txt` | Static instance (wght 700, wdth 100) cut from the variable font `AnekDevanagari[wdth,wght].ttf` with `fonttools varLib.instancer`. Copyright 2021 The Anek Project Authors. |
| `AnekDevanagari-ExtraBold.ttf` | Anek Devanagari 800 | same as above | SIL OFL 1.1, `AnekDevanagari-OFL.txt` | Static instance (wght 800, wdth 100), cut the same way. |

The Anek files are static instances because the stage's SDF text renderer (troika-three-text) reads only a variable font's default weight.
Neither family declares a Reserved Font Name, so the instances keep the family name.
