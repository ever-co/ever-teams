# Ever Teams Mobile Apps

Ever Teams Mobile Apps (iOS / Android) are built with ReactNative / Expo using [Ignite Boilerplate](https://github.com/infinitered/ignite).

- Google Android App available at: <https://play.google.com/store/apps/details?id=ever.team>
- Apple iOS App available at: ...

## Lint, type check and tests

Run these from `apps/mobile`:

- `yarn lint:check` reports ESLint findings without changing files (ESLint 8 with the eslintrc config in `package.json`, started by `bin/eslint-legacy.js`). `yarn lint` is the same with `--fix`, followed by Prettier.
- `yarn tsc --noEmit -p .` (or `yarn compile`) type-checks the app. `bin/tsc.js` runs the app's own `typescript`, the compiler ts-jest uses, not the older one hoisted to the repository root for the other packages. `tsconfig.json` sets `"strict": false` explicitly, because TypeScript 6 turns strict mode on by default.
- `yarn jest <path>` runs one spec, for example `yarn jest app/helpers/helpers.test.ts`.

Findings that predate these commands are not fixed yet, so `yarn lint:check` can report existing errors.

The config used to extend `standard`, which was never installed, so ESLint could not load it. It now extends
`eslint:recommended` and writes out the preset's non-formatting core rules inline, with the preset's options. Left out
on purpose:

- the formatting rules (`spaced-comment`, `lines-between-class-members`, `unicode-bom` and the rules Prettier owns);
- the `import/*`, `n/*` and `promise/*` rules, because those plugins are not dependencies of this app;
- on `.ts`/`.tsx` files, the core rules the TypeScript compiler already checks (`no-redeclare`, `no-dupe-class-members`,
  `no-unreachable` and similar), which the typescript-eslint preset turns off. They stay on for `.js` files.

## License and Trademark Notice

The mobile application's source code is licensed under the [GNU General Public License (GPL) v3.0](https://www.gnu.org/licenses/gpl-3.0.txt).

The app’s name, logo, and other associated brand assets, including those related to **Ever Teams** and **[Ever Co. LTD.](https://ever.co)**, are the exclusive property of **Ever Co. LTD.** These trademarks and brand elements are *not* covered by the GPL license and may not be used, modified, or redistributed without the **explicit written permission** of Ever Co. LTD.

Please note that some files may be automatically added or installed during the build process (for example, through npm dependencies). Such third-party components are governed by their **own respective licenses**, which may impose additional or more restrictive terms. It is your responsibility to review and comply with the license terms applicable to any third-party dependencies included in this project.
