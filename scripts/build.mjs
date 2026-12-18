// Empacota cada Lambda num único arquivo e gera o .zip que o Terraform envia.
// O AWS SDK v3 já vem no runtime nodejs22.x, então fica de fora do bundle.
import { build } from "esbuild";
import { rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });

for (const name of ["api", "checker"]) {
  await build({
    entryPoints: [`src/handlers/${name}.ts`],
    outfile: `dist/${name}/index.mjs`,
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    minify: true,
    sourcemap: false,
    external: ["@aws-sdk/*"],
  });
  console.log(`dist/${name}/index.mjs`);
}
