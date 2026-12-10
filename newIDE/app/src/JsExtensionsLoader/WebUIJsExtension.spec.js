// @flow

const gd: libGDevelop = global.gd;
// $FlowFixMe[cannot-resolve-module] - Runtime extensions live outside the IDE Flow root.
const webUIExtension = require('../../../../Extensions/WebUI/JsExtension');

test('registers the Web UI object and its event interface', () => {
  const extension = webUIExtension.createExtension(message => message, gd);
  try {
    const object = extension.getObjectMetadata('WebUI::Panel');
    expect(object.getName()).toBe('WebUI::Panel');
    expect(
      object
        .getAllActions()
        .get('WebUI::Panel::SendMessage')
        .getFunctionName()
    ).toBe('sendMessage');
    expect(
      object
        .getAllActions()
        .get('WebUI::Panel::SetInput')
        .getFunctionName()
    ).toBe('setInput');
    expect(object.getAllConditions().has('WebUI::Panel::HasMessage')).toBe(
      true
    );
    expect(object.getAllStrExpressions().has('MessagePayload')).toBe(true);
  } finally {
    extension.delete();
  }
});
