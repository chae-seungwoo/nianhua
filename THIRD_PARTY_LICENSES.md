# 第三方开源参考与许可声明 (Third-Party Licenses & Attributions)

本项目「指尖花园 (Fingertip Garden)」在手势状态机设计、花瓣逐片绽放缓动参数、花瓣 3D 翻滚物理与氛围微粒设计上参考了以下 MIT 协议开源项目。特此保留各项目原作者版权与 MIT 许可声明。

---

## 1. aurora-air-canvas
- **Repository**: https://github.com/shard-c6/aurora-air-canvas
- **License**: MIT License
- **Referenced Concepts**: MediaPipe Hands 21-landmark finger extension logic, pinch distance normalization, gesture priority ordering (prioritizing open-hand/index states over pinch to avoid thumb false triggers), mouse/touch fallback architecture, and gesture debouncing.

## 2. Type-Bloom
- **Repository**: https://github.com/AamirJamadar/Type-Bloom
- **License**: MIT License
- **Referenced Concepts**: Staggered botanical petal unfurling timing & easing curves, flower species palettes (rose, lotus, cherry blossom, sunflower), petal drift dynamics, ambient fireflies, and WebAudio bloom chime synthesis.

## 3. sakura-rain
- **Repository**: https://github.com/neetikapaliwal98/sakura-rain
- **License**: MIT License
- **Referenced Concepts**: Canvas falling petal physics (gravity, sinusoidal horizontal sway, rotational drift, and pointer/hand-induced wind gusts).

## 4. falling-leaves (MengTo/Skills)
- **Repository**: https://github.com/MengTo/Skills
- **License**: MIT License
- **Referenced Concepts**: 2D long-axis petal tumbling technique (horizontal scale crossing zero to simulate front → edge → back 3D flip shading instead of flat confetti).

## 5. seasonalfx
- **Repository**: https://github.com/NishikantaRay/seasonalfx
- **License**: MIT License
- **Referenced Concepts**: Soft ambient pollen, light dust, and gentle nocturnal firefly particle motion.

## 6. handtrack.js
- **Repository**: https://github.com/victordibia/handtrack.js
- **License**: MIT License
- **Usage**: Optional secondary browser hand-pose detection fallback (`open` / `closed` / `pinch` / `point`) loaded dynamically from CDN if MediaPipe Hands fails to initialize.

## 7. threejs-handtracking-101
- **Repository**: https://github.com/collidingScopes/threejs-handtracking-101
- **License**: MIT License
- **Referenced Concepts**: Depth-layered 3D flower tilt/parallax sheen, gentle scale control, and fingertip touch-to-shift-color-palette interaction.

## 8. MediaPipe Hands (@mediapipe/hands)
- **Repository**: https://github.com/google/mediapipe
- **License**: Apache License 2.0
- **Usage**: Loaded from CDN (`@mediapipe/hands`) for real-time in-browser 21-point hand landmark detection.

---

### MIT License Notice

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
