# Vendored: TurtleTools

Source: https://github.com/SentientTurtle/EVE-TurtleTools
Pinned commit: 3104629d894bd81e6574c90bbe465e10600bc035 (2026-11-24)

Copied: `eveicongenerator/`, `evesharedcache/`, `evestaticdata/`
(build outputs `target/`, `cache/`, `icons/` are not included).

## Local changes

Re-apply these after updating.

- `eveicongenerator/src/icons.rs`: with `--external_overlays`, the service bundle also carries the native large
  artwork of each type (`collect_large`): the graphic's `_128.png` and `_512.jpg`, or the icon file itself when it
  is larger than 64 px. They are listed in `large_metadata.json`. Blueprints, reactions, relics and SKINs are not
  included, and a file that cannot be fetched is skipped.
Licensing: see `LICENSE.md` (MIT for most files; the EVE Online Developer
License Agreement applies to some files and to the materials the tool accesses).

## Updating

1. Review the upstream diff since the pinned commit.
2. Replace the three directories with the new versions, keeping this file.
3. Update the pinned commit above and run the workflow manually with `force`.
