# textlint-plugin-html [![Actions Status: test](https://github.com/textlint/textlint-plugin-html/workflows/test/badge.svg)](https://github.com/textlint/textlint-plugin-html/actions?query=workflow%3A"test")

Add HTML support for [textlint](https://github.com/textlint/textlint "textlint").

What is textlint plugin? Please see <https://github.com/textlint/textlint/blob/master/docs/plugin.md>

## Installation

    npm install textlint-plugin-html

Requirements:

- textlint v13+

## Default supported extensions

- `.html`
- `.htm`

## Usage

Manually add text plugin to do following:

```
{
    "plugins": [
        "html"
    ]
}
```

Lint HTML file with textlint

```
$ textlint index.html
```

### Options
 - `extensions`: `string[]`
    - Additional file extensions for html

For example, if you want to treat `.custom-ext` as html, put following config to `.textlintrc`

 ```json
{
    "plugins": {
        "html": {
            "extensions": [".custom-ext"]
        }
    }
}
```

 - `tagNames`: `{ [tagName: string]: string }`
    - Node types of HTML elements, including custom elements such as `my-note`. Write the tag names in lowercase
    - A tag name in `tagNames` takes precedence over the default mapping. The other tag names keep the default mapping

For example, a rule for paragraphs does not check the text written directly in `<div>`, because only `<p>` is a `Paragraph` by default.
Put the following config to `.textlintrc` to check it:

```json
{
    "plugins": {
        "html": {
            "tagNames": {
                "div": "Paragraph"
            }
        }
    }
}
```

An element is treated as `Paragraph` only if text is written directly in it, and it has no block element, such as `<div>`, `<p>`, or `<table>`, in it.
In `<div><div>text</div></div>`, only the inner `<div>` is a `Paragraph`.
The other elements keep the default mapping.

Available types: `Paragraph`, `BlockQuote`, `List`, `ListItem`, `Table`, `TableRow`, `TableCell`, `Emphasis`, `Strong`, `Delete`, `Code`, and `CodeBlock`.
For the types, see [TxtAST](https://textlint.org/docs/txtnode.html).

## Tests

    pnpm install
    pnpm test

## Development

If you update snapshot, please run `pnpm run updateSnapshot`.

### Add new test case

1. add new fixture file to `test/ast-test-case/<test-case-name>/index.html`
2. pnpm run updateSnapshot
3. check outputs

### Example

`example/` lints the HTML of actual websites with an actual rule preset, and compares the results with snapshots.
It uses the built plugin.

    pnpm run build
    cd example
    pnpm test

If the results change as intended, run `pnpm run updateSnapshot` in `example/` and check the difference.

## Contributing

1. Fork it!
2. Create your feature branch: `git checkout -b my-new-feature`
3. Commit your changes: `git commit -am 'Add some feature'`
4. Push to the branch: `git push origin my-new-feature`
5. Submit a pull request :D

## License

MIT
