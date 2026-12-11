namespace gdjs {
  type WebUIData = ObjectData & {
    content: {
      entry?: string;
      title?: string;
      fillViewport?: boolean;
      trusted?: boolean;
      focusOnLoad?: boolean;
      desktopServiceMethods?: string;
    };
  };

  type WebUIValue =
    | null
    | boolean
    | number
    | string
    | WebUIValue[]
    | { [name: string]: WebUIValue };
  type WebUIRequestHandler = (
    payload: WebUIValue
  ) => WebUIValue | Promise<WebUIValue>;

  const webUIProtocol = 'gdevelop-web-ui:1';
  const webUIQueueLimit = 128;
  const webUIMaxMessageLength = 256 * 1024;

  /** A project HTML document displayed above the game canvas. */
  export class WebUIRuntimeObject extends gdjs.RuntimeObject {
    private _content: WebUIData['content'];
    private _frame: HTMLIFrameElement | null = null;
    private _width = 320;
    private _height = 180;
    private _paused = false;
    private _port: MessagePort | null = null;
    private _token = '';
    private _origin = '';
    private _firstLoad = true;
    private _outgoing: { name: string; payload: string }[] = [];
    private _incoming: { name: string; payload: string }[] = [];
    private _handlers = new Map<string, WebUIRequestHandler>();
    private _requests = new Set<number>();
    private _desktopServiceMethods: Set<string>;
    private _frameLayout = '';
    private _point: FloatPoint = [0, 0];
    private _entryFile = '';
    private _revision = '';
    private _inputs: Record<string, WebUIValue> = Object.create(null);
    private _interfaceInitialized = false;
    private _events: Set<string> | null = null;

    constructor(
      container: gdjs.RuntimeInstanceContainer,
      data: WebUIData,
      instanceData: InstanceData | undefined
    ) {
      super(container, data, instanceData);
      this._content = data.content;
      this._desktopServiceMethods = this._parseDesktopServiceMethods(
        data.content.desktopServiceMethods
      );
      this.onCreated();
    }

    override extraInitializationFromInitialInstance(
      initialInstance: InstanceData
    ): void {
      if (initialInstance.customSize) {
        this.setSize(initialInstance.width, initialInstance.height);
      }
    }

    override updateFromObjectData(
      oldData: WebUIData,
      newData: WebUIData
    ): boolean {
      this._content = newData.content;
      if (
        oldData.content.desktopServiceMethods !==
        newData.content.desktopServiceMethods
      ) {
        this._desktopServiceMethods = this._parseDesktopServiceMethods(
          newData.content.desktopServiceMethods
        );
      }
      if (oldData.content.entry !== newData.content.entry) {
        this._interfaceInitialized = false;
      }
      if (
        oldData.content.entry !== newData.content.entry ||
        oldData.content.trusted !== newData.content.trusted
      ) {
        this._unmount();
      } else if (this._frame) {
        this._frame.title = this._content.title || 'Web UI';
      }
      return true;
    }

    override getWidth(): number {
      return this._width;
    }

    override getHeight(): number {
      return this._height;
    }

    override setWidth(width: number): void {
      this.setSize(width, this._height);
    }

    override setHeight(height: number): void {
      this.setSize(this._width, height);
    }

    setSize(width: number, height: number): void {
      if (!Number.isFinite(width) || !Number.isFinite(height)) return;
      this._width = Math.max(0, width);
      this._height = Math.max(0, height);
      this.invalidateHitboxes();
    }

    override onScenePaused(): void {
      this._paused = true;
      if (this._frame) this._frame.hidden = true;
    }

    override onSceneResumed(): void {
      this._paused = false;
    }

    override onDestroyed(): void {
      this._unmount();
      this._handlers.clear();
      super.onDestroyed();
    }

    private _closePort(): void {
      this._port?.close();
      this._port = null;
      this._requests.clear();
      this._incoming.length = 0;
      this._outgoing.length = 0;
    }

    private _unmount(): void {
      this._closePort();
      this._frame?.remove();
      this._frame = null;
      this._frameLayout = '';
      window.removeEventListener('message', this._connect);
      window.removeEventListener(
        'gdjs-web-ui-files-changed',
        this._reloadFiles
      );
    }

    private _mount(parent: HTMLElement, file: string): void {
      const url = new URL(file, document.baseURI);
      if (!['http:', 'https:', 'file:'].includes(url.protocol)) return;
      if (url.protocol !== 'file:' && url.origin !== window.location.origin)
        return;
      this._token = Array.from(
        crypto.getRandomValues(new Uint32Array(4)),
        (value) => value.toString(16).padStart(8, '0')
      ).join('');
      this._entryFile = url.pathname;
      if (this._revision)
        url.searchParams.set('gdWebUIRevision', this._revision);
      url.hash = 'gd-web-ui=' + this._token;
      this._origin =
        this._content.trusted && url.protocol !== 'file:' ? url.origin : 'null';
      this._firstLoad = true;

      const frame = document.createElement('iframe');
      frame.title = this._content.title || 'Web UI';
      frame.setAttribute(
        'sandbox',
        this._content.trusted
          ? 'allow-scripts allow-forms allow-same-origin'
          : 'allow-scripts allow-forms'
      );
      frame.style.cssText = 'position:absolute;border:0;pointer-events:auto';
      frame.addEventListener('load', () => {
        if (this._firstLoad) this._firstLoad = false;
        else {
          this._token = '';
          this._closePort();
        }
      });
      this._frame = frame;
      window.addEventListener('message', this._connect);
      window.addEventListener('gdjs-web-ui-files-changed', this._reloadFiles);
      frame.src = url.href;
      parent.appendChild(frame);
    }

    private _reloadFiles = (event: Event): void => {
      const { files, revision } = (
        event as CustomEvent<{
          files: string[];
          revision: string;
        }>
      ).detail;
      if (!Array.isArray(files) || typeof revision !== 'string') return;
      const directory = this._entryFile.slice(
        0,
        this._entryFile.lastIndexOf('/') + 1
      );
      const matching = files.filter((file) =>
        new URL(file, document.baseURI).pathname.startsWith(directory)
      );
      if (!matching.length) return;
      if (matching.some((file) => !/\.css$/i.test(file)) || !this._port) {
        this._revision = revision;
        this._unmount();
      } else {
        this._port.postMessage({
          type: 'stylesheets',
          paths: matching.map(
            (file) => new URL(file, document.baseURI).pathname
          ),
          revision,
        });
      }
    };

    private _connect = (event: MessageEvent): void => {
      const frameWindow = this._frame?.contentWindow;
      if (
        !this._token ||
        !frameWindow ||
        this._port ||
        event.source !== frameWindow ||
        event.origin !== this._origin ||
        event.data?.protocol !== webUIProtocol ||
        event.data?.type !== 'connect' ||
        event.data?.token !== this._token
      )
        return;

      const channel = new MessageChannel();
      this._port = channel.port1;
      channel.port1.onmessage = ({ data }) =>
        this._receive(channel.port1, data);
      frameWindow.postMessage(
        {
          protocol: webUIProtocol,
          type: 'connected',
          token: this._token,
          inputs: this._inputs,
        },
        this._origin === 'null' ? '*' : this._origin,
        [channel.port2]
      );
      for (const message of this._outgoing) {
        channel.port1.postMessage({ type: 'message', ...message });
      }
      this._outgoing.length = 0;
      if (this._content.focusOnLoad && !this._paused) {
        this._frame?.focus({ preventScroll: true });
      }
    };

    private async _receive(port: MessagePort, data: unknown): Promise<void> {
      if (port !== this._port || !data || typeof data !== 'object') return;
      const { type, id, name, payload } = data as Record<string, unknown>;
      if (
        typeof name !== 'string' ||
        name.length === 0 ||
        name.length > 128 ||
        typeof payload !== 'string' ||
        payload.length > webUIMaxMessageLength
      )
        return;
      let value: WebUIValue;
      try {
        value = JSON.parse(payload);
      } catch {
        return;
      }
      if (type === 'message') {
        if (
          (!this._events || this._events.has(name)) &&
          this._incoming.length < webUIQueueLimit
        ) {
          this._incoming.push({ name, payload });
        }
        return;
      }
      if (
        (type !== 'request' && type !== 'desktop-service') ||
        typeof id !== 'number' ||
        !Number.isSafeInteger(id)
      )
        return;
      if (this._requests.has(id) || this._requests.size >= webUIQueueLimit)
        return;
      this._requests.add(id);
      try {
        if (this._paused) throw new Error('The Web UI scene is paused');
        let response: unknown;
        if (type === 'desktop-service') {
          if (
            !this._desktopServiceMethods.has('*') &&
            !this._desktopServiceMethods.has(name)
          ) {
            throw new Error('Desktop service method is not allowed.');
          }
          if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new Error('Desktop service parameters must be an object.');
          }
          response =
            (await gdjs.evtTools.desktopService.invoke(
              this.getRuntimeScene(),
              name,
              value
            )) ?? null;
        } else {
          const handler = this._handlers.get(name);
          if (!handler) throw new Error('Unknown Web UI request');
          response = await handler(value);
        }
        const result = JSON.stringify(response);
        if (
          typeof result !== 'string' ||
          result.length > webUIMaxMessageLength
        ) {
          throw new Error('Invalid Web UI reply');
        }
        if (port === this._port)
          port.postMessage({ type: 'reply', id, payload: result });
      } catch (error) {
        if (port === this._port) {
          port.postMessage({
            type: 'reply',
            id,
            error:
              error instanceof Error ? error.message : 'Web UI request failed',
          });
        }
      } finally {
        if (port === this._port) this._requests.delete(id);
      }
    }

    private _parseDesktopServiceMethods(methods?: string): Set<string> {
      return new Set(
        (methods || '')
          .split(',')
          .map((method) => method.trim())
          .filter(Boolean)
      );
    }

    /** Register a handler for one request name on this instance. */
    registerRequestHandler(name: string, handler: WebUIRequestHandler): void {
      this._handlers.set(name, handler);
    }

    private _initializeInterface(): void {
      if (this._interfaceInitialized) return;
      this._interfaceInitialized = true;
      this._inputs = Object.create(null);
      this._events = null;
      const metadata = this.getRuntimeScene()
        .getGame()
        .getResourceLoader()
        .getResource(this._content.entry || '')?.metadata;
      if (metadata) {
        try {
          const { webUI } = JSON.parse(metadata);
          if (
            webUI?.inputs &&
            typeof webUI.inputs === 'object' &&
            !Array.isArray(webUI.inputs)
          ) {
            Object.assign(this._inputs, webUI.inputs);
          }
          if (Array.isArray(webUI?.events))
            this._events = new Set(webUI.events);
        } catch {
          // An entry can be used without an interface declaration.
        }
      }

      if (this.getVariables().has('WebUIInputs')) {
        const values = this.getVariables().get('WebUIInputs').toJSObject();
        if (values && typeof values === 'object' && !Array.isArray(values)) {
          for (const name of Object.keys(values)) {
            if (
              !Object.prototype.hasOwnProperty.call(this._inputs, name) ||
              this._sameInputType(values[name], this._inputs[name])
            ) {
              this._inputs[name] = values[name];
            }
          }
        }
      }
    }

    private _sameInputType(left: WebUIValue, right: WebUIValue): boolean {
      return (
        typeof left === typeof right &&
        Array.isArray(left) === Array.isArray(right) &&
        (left === null) === (right === null)
      );
    }

    /** Change a declared input and notify the page. */
    setInput(name: string, payload: string): void {
      this._initializeInterface();
      if (
        !Object.prototype.hasOwnProperty.call(this._inputs, name) ||
        payload.length > webUIMaxMessageLength
      )
        return;
      try {
        const next = JSON.parse(payload) as WebUIValue;
        const current = this._inputs[name];
        if (!this._sameInputType(next, current)) return;
        this._inputs[name] = next;
        this._port?.postMessage({ type: 'input', name, payload });
      } catch {
        return;
      }
    }

    sendMessage(name: string, payload: string): void {
      if (!name || name.length > 128 || payload.length > webUIMaxMessageLength)
        return;
      try {
        JSON.parse(payload);
      } catch {
        return;
      }
      if (this._port)
        this._port.postMessage({ type: 'message', name, payload });
      else if (this._outgoing.length < webUIQueueLimit)
        this._outgoing.push({ name, payload });
    }

    hasMessage(name: string): boolean {
      const message = this._incoming[0];
      return !!message && (!name || message.name === name);
    }

    getMessageName(): string {
      return this._incoming[0]?.name || '';
    }

    getMessagePayload(): string {
      return this._incoming[0]?.payload || 'null';
    }

    consumeMessage(): void {
      this._incoming.shift();
    }

    override updatePreRender(container: gdjs.RuntimeInstanceContainer): void {
      const game = container.getGame();
      if (game.isInGameEdition()) return;
      const renderer = game.getRenderer();
      const parent = renderer.getDomElementContainer();
      if (!parent) return;
      if (!this._frame && this._content.entry) {
        this._initializeInterface();
        const resource = game
          .getResourceLoader()
          .getResource(this._content.entry);
        if (resource?.kind === 'web' && /\.html?$/i.test(resource.file)) {
          this._mount(
            parent,
            resource.file.split('/').map(encodeURIComponent).join('/')
          );
        }
      }
      const frame = this._frame;
      if (!frame) return;

      frame.hidden =
        this._paused ||
        this.isHidden() ||
        !container.getLayer(this.getLayer()).isVisible();
      if (frame.hidden) return;
      const fill = this._content.fillViewport;
      let rectangle = '0px 0px 100% 100%';
      if (!fill) {
        this._point[0] = this.getX();
        this._point[1] = this.getY();
        const [x, y] = renderer.convertCanvasToDomElementContainerCoords(
          this._point,
          this._point
        );
        rectangle = `${x}px ${y}px ${(this._width / game.getGameResolutionWidth()) * 100}% ${(this._height / game.getGameResolutionHeight()) * 100}%`;
      }
      const layout = `${rectangle} ${this.getZOrder()}`;
      if (layout !== this._frameLayout) {
        const [left, top, width, height, zIndex] = layout.split(' ');
        Object.assign(frame.style, { left, top, width, height, zIndex });
        this._frameLayout = layout;
      }
    }
  }

  gdjs.registerObject('WebUI::Panel', gdjs.WebUIRuntimeObject);
}
