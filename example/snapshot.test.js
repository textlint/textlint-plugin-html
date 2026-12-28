import fs from "node:fs";
import path from "node:path";
import { createLinter, loadTextlintrc } from "textlint";
import { describe, expect, it } from "vitest";

const exampleDir = import.meta.dirname;
const fixturesDir = path.join(exampleDir, "test");

describe("lint actual websites with an actual preset", async () => {
    const linter = createLinter({
        descriptor: await loadTextlintrc({
            configFilePath: path.join(exampleDir, ".textlintrc.json"),
            node_modulesDir: path.join(exampleDir, "node_modules")
        })
    });

    it.each(fs.readdirSync(fixturesDir))("%s", async (fileName) => {
        const result = await linter.lintFiles([path.join(fixturesDir, fileName)]);
        const messages = result.flatMap(({ messages }) =>
            messages.map(({ ruleId, message, loc, range }) => ({ ruleId, message, loc, range }))
        );
        await expect(JSON.stringify(messages, null, 4) + "\n").toMatchFileSnapshot(
            path.join(exampleDir, "snapshots", `${fileName}.json`)
        );
    });
});
