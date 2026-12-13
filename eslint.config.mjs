import eslint from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/**", ".expo/**", "dist-expo/**", "coverage/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.flat.recommended.rules,
  },
  {
    // A phone shows an error screen for text outside <Text>; the web build and the tests do not.
    files: ["app/**/*.tsx", "src/**/*.tsx"],
    ignores: ["**/*.test.tsx", "src/test-support/**", "app/+html.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...["JSXFragment", "JSXElement:not([openingElement.name.name=/Text$/])"].map((parent) => ({
          selector: `${parent} > JSXText[value=/\\S/]`,
          message: "Text must be inside <Text>.",
        })),
      ],
    },
  },
);
