# cyanotype-renderer

[English](README.md) | 한국어

![X선처럼 인화된 물고기](docs/screenshot.webp)

three.js 장면, 사진, 영상을 실시간으로 시아노타입 네거티브로 인화하는 WebGL 2 렌더러입니다. 색상 필터가 아니라 자외선 투과, 노광, 특성곡선, 안료 스펙트럼을 차례로 계산합니다. 이론과 출처는 [docs/RESEARCH.ko.md](docs/RESEARCH.ko.md)에 있습니다.

[데모 열기](https://yuhwanjun.github.io/cyanotype-renderer/) (영문)

## 설치

```sh
npm install yuhwanjun/cyanotype-renderer three
```

## 사용

```js
import { CyanotypeRenderer } from 'cyanotype-renderer';

const cyanotype = new CyanotypeRenderer(renderer, { emulsion: 'gelatin', lightSize: 1 });

renderer.setAnimationLoop(() => cyanotype.render(scene, camera, dt)); // renderer.render 대신
```

SkinnedMesh, InstancedMesh, 모프 타깃, Points, Line, 다중 재질, 원근·직교 카메라, 렌더 타깃 출력을 확인했습니다.

### 물체의 자외선 차단 방식

```js
mesh.userData.cyanotype = { kind: 'solid', density: 1.5 };
```

| 값 | 뜻 |
|---|---|
| `kind: 'shell'` | 기본값. 얇은 막이나 겉껍질. `density`는 한 겹당 광학 농도 |
| `kind: 'solid'` | 속이 찬 닫힌 메시. `density`는 월드 단위 길이당 농도. 구멍 난 메시에는 쓰지 마세요 |
| `kind: 'ignore'` | 인화하지 않음 |
| `rim` | 0~1. 비스듬한 막이 진해지는 정도 |
| `map`, `mapInvert` | 농도를 조절할 텍스처(잎맥 등) |
| `size` | Points 크기 |

정점 속성 `cyDensity`(float)를 넣으면 정점마다 농도를 곱합니다. 농도 1은 자외선의 90%를, 2는 99%를 막습니다. 흰 부분을 얻으려면 1.5 안팎이 필요합니다.

### 정점 셰이더로 움직이는 메시

재질의 `onBeforeCompile`로 만든 변형은 필름 패스가 알 수 없습니다. 대신 `deform`을 쓰면 원래 재질과 인화에 함께 적용됩니다.

```js
import { deform } from 'cyanotype-renderer';
const time = { value: 0 };
deform(mesh, 'void cyDeform(inout vec3 p, inout vec3 n) { p.x += sin(uTime + p.y); }', { uTime: time });
```

### 사진, 영상, 캔버스

```js
cyanotype.set({ mode: 'positive' });
cyanotype.renderTexture(videoTexture, dt, { fit: 'cover' });
```

### 옵션

`cyanotype.set({ ... })`로 언제든 바꿉니다. 전체 목록과 기본값은 [src/index.js](src/index.js)의 `DEFAULTS`에 있습니다.

| 옵션 | 효과 |
|---|---|
| `mode` | `photogram` 물체의 그림자를 인화 / `negative` 장면의 밝은 곳이 파랗게 / `positive` 밝은 곳이 희게 |
| `emulsion` | `gelatin`, `herschel`, `newAcid`, `newWater`, `dichromate`, 또는 `[[logH, 농도], ...]` |
| `exposure` | 노출(스톱) |
| `lightSize`, `light` | 광원 지름(도), 빛의 기울기 `[x, y]` |
| `persistence` | 잔상(초). 길수록 장노출 |
| `opacity` | 모든 물체의 차단 농도 배율 |
| `bleach`, `tannin` | 알칼리 표백, 탄닌 토닝 |
| `grain`, `mottle`, `bleed`, `relief`, `solarize` | 종이결, 얼룩, 번짐, 요철, 암부 반전 |
| `coat` | `'full'` 또는 `{ x, y, width, height, roughness }`. 붓으로 바른 영역 |
| `view` | `film`, `exposure`, `density`, `print` 중 볼 단계 |
| `samples`, `resolution` | 품질과 속도 |

### 인화 과정 재현

```js
cyanotype.coat();            // 노란 감광지
await cyanotype.expose();    // exposeTime초 동안 빛을 누적
await cyanotype.wash();      // 수세, 산화
cyanotype.live();            // 실시간 모드로 복귀
```

그 밖에 `measure(x, y)`는 한 점의 노광량과 농도를, `palette.paper`는 종이색 CSS 값을 돌려줍니다. 장면 크기가 크게 바뀌면 `fitPaper(scene)`을 부르세요.

## 성능

2880×1800에서 프레임당 2.2~4.6 ms(Apple M2 Ultra, Chrome, 데모 장면 4종 포토그램). 다른 기기에서는 측정하지 않았습니다. 느리면 `resolution`과 픽셀 비율을 먼저 낮추세요. 데모는 프레임이 밀리면 해상도를 자동으로 낮춥니다.

## 제약

- `THREE.WebGLRenderer` 전용입니다. WebGPURenderer(TSL)는 지원하지 않습니다.
- `EXT_color_buffer_float`가 필요합니다. `EXT_float_blend`가 없으면 `solid`의 정밀도가 떨어집니다.
- 빛의 굴절과 산란은 계산하지 않습니다. 유리도 두께만큼 흡수하는 물체로 다룹니다.

## 개발

`npm install` 뒤에 `npm run dev`로 데모를 엽니다. 자세한 내용은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다.

## 라이선스와 출처

코드는 [MIT](LICENSE) 라이선스입니다. 특성곡선 수치는 Mike Ware의 [*Cyanomicon*](https://www.mikeware.co.uk/downloads/-Cyanomicon.pdf)(2014) 도표에서 읽은 것입니다. 이 프로젝트는 저자와 관련이 없습니다.
