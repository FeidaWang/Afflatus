# Third-party notices

## Company logos

Files under `public/assets/sectors/logos/` are trademarks of their respective
companies. They are used on the sectors page only to identify each company and
imply no affiliation or endorsement. Each file's source page, source URL,
retrieval date and SHA-256 are recorded in
`public/assets/sectors/logos/manifest.json`.

The October 2026 observatory adds Xiaomi and StepFun official SVG marks.
Their original URLs and SHA-256 digests are recorded in the `makers` registry
of `public/data/sectors-observatory/2026-10-09.json`. These trademarks are used
for identification; representative chart colors are editorial choices.

## Fonts on the sectors page (SIL Open Font License 1.1)

`public/assets/fonts/newsreader-var.woff2`, `hanken-grotesk-var.woff2` and
`noto-serif-sc-subset.woff2` are subsets converted to WOFF2 from the
google/fonts repository (`ofl/newsreader`, `ofl/hankengrotesk`,
`ofl/notoserifsc`; the Noto Serif SC subset is a static weight-600 instance).

- Newsreader — Copyright 2020 The Newsreader Project Authors (http://github.com/productiontype/Newsreader)
- Hanken Grotesk — Copyright 2021 The Hanken Grotesk Project Authors (https://github.com/marcologous/hanken-grotesk)
- Noto Serif SC — Copyright 2012 Google Inc. All Rights Reserved.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

## Vibe-Trading research integration

Private daily data adapters, technical indicators, retrospective pattern helpers and P2 research tools use HKUDS/Vibe-Trading at commit 251b094320c1f97d1486626d3618113526914d4c. The English sentiment lexicon and tokenizer in src/features/vibe-markets/sentiment.js are derived from agent/src/tools/sentiment_tool.py, Copyright (c) 2026 Vibe-Trading Contributors, MIT License. Upstream MIT license and root NOTICE: integrations/vibe-us-crypto-kit/licenses/. No upstream font files are included. Original source remains an ignored, pinned local reference; code permission does not establish market-data redistribution permission. The Bitcoin Fear & Greed Index is attributed to Alternative.me beside its displayed data.

## Lightweight component rendering

The frontend resolves React-compatible component imports through Preact 11.0.1
(`preact/compat`); the original React packages remain for package peer contracts.
Preact is MIT licensed: https://github.com/preactjs/preact/blob/main/LICENSE.
Build-time HTML rendering uses `preact-render-to-string`, also MIT licensed.

`public/assets/fonts/labs-serif-ui.woff2` is a further subset of the existing
OFL Noto Serif SC reading font. The original font and license remain available
for complete novel text. Reproduction: `scripts/subset-labs-font.py` with
fontTools 4.67.0 and its WOFF dependencies. No new font or paid service is used.

## Election maps

Files under `public/assets/elections/maps/` are simplified, projected derivatives
of official boundary data. Each source's URL, retrieval time, licence, boundary
version, election validity and SHA-256 are recorded in that folder's
`manifest.json`. They are for display, not legal or boundary-precise use.

- U.S. Census Bureau, TIGER/Line and Cartographic Boundary files (not copyrighted;
  CC0 1.0 on data.gov; credit the Census Bureau). TIGER/Line is a registered
  trademark of the Census Bureau, which does not endorse this site.
- © State Government of Victoria (Victorian Electoral Commission), Vicmap Admin,
  CC BY 4.0. Electorate names come from the same data.
- © State of New South Wales (Spatial Services), NSW Administrative Boundaries,
  CC BY. Electorate names come from the same data.

`scripts/build-election-geography.mjs` reproduces them with mapshaper 0.7.101,
run through npx. mapshaper is not a dependency of the site.

## Political party emblems

Files under `public/assets/elections/parties/` are official party emblems and
trademarks of their respective political parties (Democratic Party, Republican
Party, Australian Labor Party, Liberal Party of Australia, National Party of
Australia, Australian Greens, Pauline Hanson's One Nation, Victorian
Socialists, Libertarian Party, Australian Citizens Party, Family First, Animal
Justice Party, The West Party, Legalise Cannabis, Shooters, Fishers and Farmers,
Australian Democrats, Socialist Alliance, I'm Voting to Avoid the Fine and The
Republican Make Australia Great Again), plus two geometric editorial marks for
Independent and Other categories. Party emblems are used on the elections page
solely for factual party identification and imply no affiliation or endorsement.
Each file's upstream source page, source URL, retrieval date, licence note and
SHA-256 digests are recorded in `public/assets/elections/parties/manifest.json`.

## Prior-election baselines

Files under `public/assets/elections/baselines/` contain official prior-election
district and region results displayed as clearly labelled historical baselines
while upcoming elections have not yet reported votes. Upstream source URLs,
retrieval timestamps, workbook SHA-256 digests and output digests are recorded
in that folder's `manifest.json`:

- © State of New South Wales (NSW Electoral Commission), 2023 New South Wales
  state general election Legislative Assembly results, Creative Commons
  Attribution (CC BY).

## Elections 3D map: basemap and renderer

The "Where the seats went" card on the Victorian Assembly page draws its basemap
from Esri's Light Gray Canvas base tiles
(`services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base`),
loaded by the reader's browser and recoloured in the page. The attribution shown
on the map is "Esri · HERE · Garmin · © OpenStreetMap contributors". Use of the
tiles is subject to Esri's terms of use; nothing is copied into this repository.

The map is drawn with three.js (MIT licence, © three.js authors), bundled from
the `three` npm package.


## Hoshimi-dera star garden

The entrance, hall, paper lantern and garden poster derive from the project's own Hoshimi-dera autumn garden and Pack 08 models. Surface textures include CC0 materials from [Poly Haven](https://polyhaven.com/license), [ambientCG](https://docs.ambientcg.com/license/) and [cgbookcase](https://www.cgbookcase.com/textures/).

The desktop tier uses the master's CC0 Moss001, LeafSet019/022/024/027, pine twig, wood, bark and dry rock scans. The lacquer weathering, moss clumps, growth rings and paper fibres derive from the project's own material graphs and authored fields. Basis Universal supplies KTX2 transcoding under Apache 2.0. [Basis Universal notice and license](public/horoscope-scene/basis-license.txt)

The desktop meshes use the Draco glTF decoder bundled with three.js, licensed under Apache 2.0. The M2 lightmaps were baked from the project’s blue-hour scene. [Google Draco](https://github.com/google/draco) · [Apache 2.0 license text](public/horoscope-scene/basis-license.txt)

### Sky atlas

The Milky Way layer uses the celestial background from Ernie Wright’s
[Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/), NASA/Goddard Space Flight
Center Scientific Visualization Studio, Gaia DR2 data from ESA/Gaia/DPAC.
The garden maps the background onto a hemisphere, compresses its luminance
and applies its own colour grading. [SVS usage information](https://svs.gsfc.nasa.gov/help/).

The stellar coordinates, visual magnitudes and B−V colours come from
[XHIP, Anderson & Francis (2012)](https://cdsarc.cds.unistra.fr/viz-bin/cat/V/137D)
via [D3-Celestial](https://github.com/ofrohn/d3-celestial/tree/master/data).
The twelve outlines in `src/horoscope/scene/zodiac.json` use its
[constellation lines](https://github.com/ofrohn/d3-celestial/blob/master/data/constellations.lines.json).
D3-Celestial © 2015 Olaf Frohn, [BSD 3-Clause license](public/horoscope-scene/d3-celestial-license.txt).

To regenerate the assets, place [milkyway_2020_8k.exr](https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/milkyway_2020_8k.exr)
and [stars.8.json](https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/stars.8.json)
together and run `node scripts/horoscope-sky.mjs <source-directory>`. The script
verifies the source hashes and emits the three WebP maps, `brightStars.json`
and `xhip.bin`. The site serves all layers locally.

### Zodiac figures

The [twelve illustrations](public/horoscope-scene/figures/) by Johan Meuris
come from [Stellarium's modern sky culture](https://github.com/Stellarium/stellarium/tree/master/skycultures/modern).
The original PNGs and their in-scene outlines use the [Free Art License](https://artlibre.org/licence/lal/en/).
The [registration data](src/horoscope/scene/figureAnchors.json) adapted from Stellarium
by looking up each Hipparcos ID in XHIP use [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
[Sources and attribution](public/horoscope-scene/figures/CREDITS.txt)
