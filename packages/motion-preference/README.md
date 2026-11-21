# Animation preference

The Hub's settings gear offers **Always play animations** (the default),
**Use device setting**, and **Reduce animations**. Choices are stored under
`music-learning-tools.motion-preference`, independently of Classroom Tools.
They apply across Music Learning Tools on the same origin in this browser.
Separate development ports have separate storage.

Import `@mlt/motion-preference` before mounting tools that have reduced-motion
CSS. Importing sets `html[data-motion-preference]` and `html[data-reduced-motion]`.
Use the resolved `data-reduced-motion="true"` attribute in CSS instead of the
device media query. Use `shouldReduceMotion()` for animation decisions and
`watchMotionPreference()` for reactive consumers; it calls back immediately and
returns an unsubscribe function.

The module watches device changes, other-tab storage updates, and back/forward
navigation. `setMotionPreference()` returns false when saving fails; the Hub
then explains that the choice applies to the current page only. Clearing site
data restores the default. Existing reduced-motion behaviors are preserved;
this preference does not stop essential music playback or simulation.

Run the focused non-browser tests from the repository root:

```sh
pnpm exec tsx --test packages/motion-preference/tests/preference.test.ts
```
