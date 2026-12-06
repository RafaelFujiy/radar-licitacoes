// @ts-check
import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/.next/**", "**/coverage/**", "**/next-env.d.ts"] },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Regra de arquitetura (docs/como-trabalhar.md, seção 6): variável de ambiente só no módulo config.
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Leia variáveis de ambiente só em src/config.ts, com loadConfig do @radar/shared.",
        },
      ],
    },
  },
  {
    files: ["**/config.ts", "**/*.config.ts"],
    rules: { "no-restricted-properties": "off" },
  },

  // Arquivos de configuração de ferramentas ficam fora dos tsconfig: lint sem informação de tipo.
  {
    files: ["**/*.config.{js,mjs,ts}"],
    ...tseslint.configs.disableTypeChecked,
  },

  // Web: regras do Next e dos hooks do React.
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    plugins: { "@next/next": nextPlugin, "react-hooks": reactHooks },
    settings: { next: { rootDir: "apps/web" } },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      ...reactHooks.configs.flat.recommended.rules,
    },
  },

  // Por último: desliga as regras de estilo que o Prettier já cuida.
  prettier,
);
