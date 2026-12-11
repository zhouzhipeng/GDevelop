# Native Web UI objects

## Problem and goal

Authors can embed a URL with the Iframe extension and run JavaScript from an event. A local web interface still needs its own resource packaging, mount and unmount logic, and communication with the scene. MoneyMoney implements those pieces with `app/mm-frame-host.js`, `app/mm-ipc.js`, an Iframe action, and HTML and CSS files registered as JavaScript resources.

Add a bundled **Web UI** object that loads an authored HTML entry point, packages its local files for preview and export, and exchanges messages with its scene. MoneyMoney is the first integration. Its dashboard should keep its existing HTML, CSS, chart, forms, and service-backed operations.

## Using Web UI

1. Create a Web UI object, select its local HTML entry, and import the package files listed by the editor. Put the entry and its relative dependencies inside the same directory tree. Choose HTML only if the dependent resources are already registered.
2. Place one or more instances in the scene. Select **Fill the viewport** for a full-window interface.
3. GDevelop places the bridge client beside each packaged HTML document and automatically adds it before the page scripts in preview, export, and HTML hot reload. Use `window.GDevelopWebUI` to exchange messages. Existing client tags are preserved.
4. Optionally add `gdevelop-web-ui.json` next to the entry. For example, `{"inputs":{"symbol":"BTCUSDT"},"events":["periodChanged"]}` declares a string default and an event name. GDevelop reads the declaration at import and offers names in the event editor. Reimport to apply changes to the declaration. A `WebUIInputs` object structure can override defaults or add instance inputs.
5. In the desktop preview, CSS edits reload linked stylesheets in the current page. Other package file edits reload the affected Web UI documents. The scene stays running. Move the package directory to another project and select the same entry to reuse the files and interface.

## Authoring and resource contract

- From the object editor, choose a local HTML entry. Review and import the package files or import the entry alone. Open the entry and edit its files with ordinary web tools. The scene editor renders a labeled, resizable rectangle without executing the page. Run the interface through regular game preview.
- A Web UI instance supports a scene-editor rectangle in game-resolution coordinates or a fill mode that covers the preview or game viewport. Web UI sits above the game canvas. Support visibility, focus, and ordering between Web UI instances. Inactive scenes hide their overlays and restore them on resume. The runtime removes an instance's frame and closes its connection on deletion or scene unload.
- Register package files under the additive `web` resource kind. The object references an HTML entry by resource name. Package directories are copied relative to the project directory. Use the same entries for local preview, packaged desktop preview, and web export. Copy the list to the reserved `__gdevelop_web/` export directory, preserving paths below the package root so relative HTML, CSS, and JavaScript references retain their meaning. Existing non-Web UI resources keep their current export paths.
- Reject missing entries, files outside the package root, symlink escapes, and ambiguous destination paths. Identify the resource and path in the validation error. Publish only the selected files. Local CSS, traditional scripts, and assets cover the initial compatibility target. Verify browser modules against each supported serving environment before promising parity.

## Runtime and event interface

- The runtime mounts each page in its own iframe and uses a versioned message bridge scoped to the owning instance. A small engine-provided client script, injected into the packaged HTML, exposes `connect()`, `send(name, payload)`, `onMessage(listener)`, and `request(name, payload)`. Payloads and results are JSON values. Register the host listener before navigation. Tie each port to the expected frame and navigation, check the source and expected origin where available, and close the channel on reload or disposal. Define a bounded queue and return a connection or request error on timeout. Reject ambiguous request outcomes explicitly so callers can decide whether retrying is safe.
- Use **Web message received** to pick the originating instances and inspect their oldest queued message. Consume that message after handling it. **Send a web message** and **Set a Web UI input** update the page. Multiple messages keep their order. Use the existing event scope and object-picking rules.
- The **Allowed desktop service methods** property is scoped to each Web UI object. New objects default to `*`, which allows all methods. Use a comma-separated list to restrict calls. A page calls `GDevelopWebUI.desktopService.invoke(method, params)` with a JSON object. GDevelop checks the method and payload on the host side, then uses the game's existing Electron IPC. An empty or omitted property denies all methods in existing projects. The bridge rejects calls when the desktop service is unavailable and does not expose Electron to the page.
- Support explicit project handlers for named requests through the public runtime interface. A Web UI object exposes only the handlers configured for that instance. Frame code receives only the Web UI client for that instance. Treat page content that explicitly needs same-origin browser semantics as trusted project code and expose that setting in the editor. Validate the default sandbox and existing CSP with local preview, desktop preview, and web export before deciding the MoneyMoney setting. Keep the project's desktop-service method allowlist and request validation regardless of the iframe configuration.

## Implementation and compatibility

Register object metadata and runtime code in a bundled `Extensions/WebUI` extension. Use the existing GDJS DOM overlay container and coordinate conversion. Add the scene-editor renderer and object properties in `newIDE/app/src/ObjectsRendering` and the object editor. Bind new action and condition types to explicit GDL names in `SystemInstructionNames.js` and expose their types through the generated catalogs and runtime declarations.

Add resource registration and serialization in `Core/GDCore/Project/ResourcesContainer`, the matching `GDevelop.js` bindings and GDL resource schema, and the editor resource import flow. Route package copying through the preview and export resource pipeline around `GDJS/GDJS/IDE/ExporterHelper.cpp`. Share path validation and file mapping between both pipelines.

Keep Iframe extension code and identifiers compatible with existing projects. Projects opt in by adding a Web UI object and package. An iframe remains the rendering implementation so the browser handles layout, forms, and focus. Treat the DOM overlay as a separate render surface for the first release. Canvas capture, canvas interleaving, a visual HTML editor, remote URL embedding, bundler integration, and mobile packaging are outside this release.

Allocate one frame and connection per active instance. Update placement when the rectangle, visibility, or viewport changes. Avoid polling the document per frame and process queued messages within a fixed budget. Show a clear disconnected or failed state when the entry cannot load or the bridge cannot connect.

## MoneyMoney migration and rollout

1. Land the object, resource packaging, and bridge with an engine fixture that uses a nested stylesheet and script. Verify preview and web export first.
2. Register `app/` with `moneymoney-dashboard.html` as the entry, place a fill-mode Web UI in the Game scene, and use the engine client in `mm-ipc.js`. Preserve the dashboard's existing call interface and error handling. Move only the allowlisted desktop-service dispatch into a project handler. Remove the Iframe create action and the custom frame mount, handshake, and teardown once the new path works.
3. Validate the edited GDL and generated JavaScript, then apply the MoneyMoney workflow for reload and verification. Use the dashboard fixture for account and trade flows. Run it in the browser and over native desktop IPC. Update the current project structure and verification notes to describe the new entry path.

## Tests and acceptance

| Area | Required evidence |
| --- | --- |
| Authoring | Add and place the object, choose a package, round-trip `project.gdl`, and generate catalogs with the object and its instructions. |
| Packaging | Nested relative paths load in local preview and web export, including two packages with identical filenames. Missing, unlisted, or out-of-root files never appear in the output. Existing resource exports still pass. |
| Lifecycle | Resize and fullscreen update placement. Scene push, resume, replacement, deletion, and preview restart leave no orphan frames or channels. Clicking a field and typing work inside the overlay. |
| Messaging | Two instances exchange independent messages with their scenes. Multiple messages retain order. Navigation, malformed payloads, mismatched sources, unknown requests, and disposal are covered. |
| MoneyMoney | Start the project with the fixture, verify the summary and positions render, open the chart and a trading dialog, and exercise an allowlisted command and service error. Run the dashboard unit and preview smoke tests. Repeat native IPC verification in a desktop preview backed by the fixture. |

## Alternatives and open questions

An Iframe extension upgrade would reuse the existing action but leave local project packaging and scene-object authoring implicit. A full web-app project type would introduce a second authoring and runtime mode for features that fit inside a scene. A Web UI object gives this feature a place in the current project model.

Confirm browser behavior around relative resources, CSP, and origin handling in a sandboxed iframe before freezing the export and trust defaults. Confirm where the editor can report load and bridge failures without covering a full-viewport interface. Treat mobile support and canvas capture as decisions for a later release.
