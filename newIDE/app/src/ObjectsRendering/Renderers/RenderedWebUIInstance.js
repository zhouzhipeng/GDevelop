// @flow
import RenderedInstance from './RenderedInstance';
import * as PIXI from 'pixi.js-legacy';

export default class RenderedWebUIInstance extends RenderedInstance {
  _panel = new PIXI.Graphics();
  _label = new PIXI.Text('Web UI', {
    fill: '#ececf3',
    fontSize: 14,
    fontFamily: 'sans-serif',
  });
  _width = -1;
  _height = -1;

  constructor(...args: any) {
    super(...args);
    const container = new PIXI.Container();
    container.addChild(this._panel, this._label);
    this._pixiObject = container;
    this._pixiContainer.addChild(container);
    this._label.position.set(8, 5);
  }

  getDefaultWidth(): number {
    return 320;
  }

  getDefaultHeight(): number {
    return 180;
  }

  update() {
    const width = this.getWidth();
    const height = this.getHeight();
    if (width !== this._width || height !== this._height) {
      this._width = width;
      this._height = height;
      this._panel
        .clear()
        .lineStyle(1, 0x777b98)
        .beginFill(0x34364b, 0.7)
        .drawRect(0, 0, width, height)
        .endFill();
    }
    this._pixiObject.position.set(this._instance.getX(), this._instance.getY());
  }

  onRemovedFromScene(): void {
    super.onRemovedFromScene();
    this._pixiObject.destroy({ children: true });
  }

  static getThumbnail(): string {
    return 'JsPlatform/Extensions/text_input.svg';
  }
}
