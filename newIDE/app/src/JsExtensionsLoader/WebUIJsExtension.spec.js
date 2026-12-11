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

test('exposes the desktop allowlist and checkbox values to the object property editor', () => {
  const project = gd.ProjectHelper.createNewGDJSProject();
  const extension = webUIExtension.createExtension(message => message, gd);
  gd.JsPlatform.get().addNewExtension(extension);
  extension.delete();
  try {
    const object = project
      .getObjects()
      .insertNewObject(project, 'WebUI::Panel', 'Panel', 0);
    const configuration = object.getConfiguration();
    expect(
      configuration
        .getProperties()
        .get('desktopServiceMethods')
        .getValue()
    ).toBe('*');
    expect(
      configuration.updateProperty(
        'desktopServiceMethods',
        'snapshot, strategy'
      )
    ).toBe(true);
    for (const name of ['fillViewport', 'focusOnLoad', 'trusted']) {
      expect(
        configuration
          .getProperties()
          .get(name)
          .getValue()
      ).toBe('false');
      expect(configuration.updateProperty(name, '1')).toBe(true);
      expect(
        configuration
          .getProperties()
          .get(name)
          .getValue()
      ).toBe('true');
      expect(configuration.updateProperty(name, '0')).toBe(true);
      expect(
        configuration
          .getProperties()
          .get(name)
          .getValue()
      ).toBe('false');
    }
    const allowlist = configuration
      .getProperties()
      .get('desktopServiceMethods');
    expect(allowlist.getLabel()).toBe('Allowed desktop service methods');
    expect(allowlist.getValue()).toBe('snapshot, strategy');
  } finally {
    project.delete();
  }
});
