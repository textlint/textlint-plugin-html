// LICENSE : MIT
import { parse } from "./html-to-ast.js";
import { customizableNodeTypes, type TagNames } from "./mapping.js";
export type HTMLProcessorOptions = {
    extensions?: string[];
    tagNames?: TagNames;
}

function validateTagNames(tagNames: TagNames) {
    for (const [tagName, nodeType] of Object.entries(tagNames)) {
        if (!customizableNodeTypes.includes(nodeType)) {
            throw new Error(
                `textlint-plugin-html: tagNames["${tagName}"] is "${nodeType}", but it should be one of ${customizableNodeTypes.join(", ")}`
            );
        }
    }
}

export default class HTMLProcessor {
    config: HTMLProcessorOptions;
    extensions: string[];

    constructor(config: HTMLProcessorOptions) {
        this.config = config;
        this.extensions = this.config.extensions ? this.config.extensions : [];
        validateTagNames(this.config.tagNames ?? {});
    }

    availableExtensions() {
        return [
            ".htm",
            ".html"
        ].concat(this.extensions);
    }

    processor(_ext: string) {
        const { tagNames } = this.config;
        return {
            preProcess(text: string, _filePath: string) {
                return parse(text, { tagNames });
            },
            postProcess(messages: Array<any>, filePath?: string) {
                return {
                    messages,
                    filePath: filePath ? filePath : "<html>"
                };
            }
        };
    }
}
