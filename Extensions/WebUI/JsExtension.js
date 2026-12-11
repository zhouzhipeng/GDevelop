//@ts-check
/// <reference path="../JsExtensionTypes.d.ts" />

/** @type {ExtensionModule} */
module.exports = {
  createExtension: function (_, gd) {
    const icon = 'JsPlatform/Extensions/text_input.svg';
    const extension = new gd.PlatformExtension();
    extension
      .setExtensionInformation(
        'WebUI',
        _('Web UI'),
        _('Display a local HTML interface and exchange messages with it.'),
        'GDevelop',
        'MIT'
      )
      .setCategory('User interface');

    const implementation = new gd.ObjectJsImplementation();
    const defaults = {
      entry: '',
      title: 'Web UI',
      fillViewport: false,
      trusted: false,
      focusOnLoad: false,
      desktopServiceMethods: '*',
    };

    implementation.content = { ...defaults };

    implementation.getProperties = function () {
      const properties = new gd.MapStringPropertyDescriptor();
      const content = this.content;
      properties
        .getOrCreate('entry')
        .setValue(content.entry || '')
        .setType('resource')
        .addExtraInfo('web')
        .setLabel(_('HTML entry'));
      properties
        .getOrCreate('title')
        .setValue(content.title ?? defaults.title)
        .setType('string')
        .setLabel(_('Accessible title'));
      properties
        .getOrCreate('fillViewport')
        .setValue(content.fillViewport ? 'true' : 'false')
        .setType('boolean')
        .setLabel(_('Fill the viewport'));
      properties
        .getOrCreate('trusted')
        .setValue(content.trusted ? 'true' : 'false')
        .setType('boolean')
        .setLabel(_('Allow same-origin access'))
        .setDescription(_('Use only for trusted project pages.'));
      properties
        .getOrCreate('focusOnLoad')
        .setValue(content.focusOnLoad ? 'true' : 'false')
        .setType('boolean')
        .setLabel(_('Focus when ready'));
      properties
        .getOrCreate('desktopServiceMethods')
        .setValue(content.desktopServiceMethods || '')
        .setType('string')
        .setLabel(_('Allowed desktop service methods'))
        .setDescription(
          _(
            'Use * to allow all methods, enter comma-separated method names, or leave empty to deny all requests.'
          )
        );
      return properties;
    };

    implementation.updateProperty = function (name, value) {
      if (!Object.prototype.hasOwnProperty.call(defaults, name)) return false;
      this.content[name] =
        typeof defaults[name] === 'boolean'
          ? value === '1' || value === 'true'
          : value;
      return true;
    };

    const object = extension
      .addObject(
        'Panel',
        _('Web UI'),
        _('A local HTML interface.'),
        icon,
        implementation
      )
      .setCategory('User interface')
      .setIncludeFile('Extensions/WebUI/webuiruntimeobject.js')
      .addDefaultBehavior('ResizableCapability::ResizableBehavior');

    object
      .addScopedAction(
        'SendMessage',
        _('Send a web message'),
        _('Send a named message to the page.'),
        _('Send _PARAM1_ with JSON _PARAM2_ to _PARAM0_'),
        '',
        icon,
        icon
      )
      .addParameter('object', _('Web UI'), 'Panel', false)
      .addParameter('string', _('Name'), '', false)
      .addParameter('string', _('JSON payload'), '', false)
      .setFunctionName('sendMessage');

    object
      .addScopedCondition(
        'HasMessage',
        _('Web message received'),
        _(
          'Check the oldest pending web message. An empty name matches any message.'
        ),
        _('_PARAM0_ received a web message named _PARAM1_'),
        '',
        icon,
        icon
      )
      .addParameter('object', _('Web UI'), 'Panel', false)
      .addParameter('string', _('Name'), 'webUIEventName', false)
      .setFunctionName('hasMessage');

    object
      .addScopedAction(
        'ConsumeMessage',
        _('Consume the web message'),
        _('Remove the oldest pending message after handling it.'),
        _('Consume the oldest web message from _PARAM0_'),
        '',
        icon,
        icon
      )
      .addParameter('object', _('Web UI'), 'Panel', false)
      .setFunctionName('consumeMessage');

    object
      .addStrExpression(
        'MessageName',
        _('Web message name'),
        _('Name of the oldest pending web message.'),
        '',
        icon
      )
      .addParameter('object', _('Web UI'), 'Panel', false)
      .setFunctionName('getMessageName');

    object
      .addStrExpression(
        'MessagePayload',
        _('Web message JSON'),
        _('JSON payload of the oldest pending web message.'),
        '',
        icon
      )
      .addParameter('object', _('Web UI'), 'Panel', false)
      .setFunctionName('getMessagePayload');

    object
      .addScopedAction(
        'SetInput',
        _('Set a Web UI input'),
        _(
          'Update an input declared by the Web UI package or the WebUIInputs object variable.'
        ),
        _('Set input _PARAM1_ to JSON _PARAM2_ on _PARAM0_'),
        '',
        icon,
        icon
      )
      .addParameter('object', _('Web UI'), 'Panel', false)
      .addParameter('string', _('Input name'), 'webUIInputName', false)
      .addParameter('string', _('JSON value'), '', false)
      .setFunctionName('setInput');

    return extension;
  },
  runExtensionSanityTests: function (gd, extension) {
    const object = extension.getObjectMetadata('WebUI::Panel');
    return [
      object.getName() === 'WebUI::Panel' ? null : 'Missing Web UI object',
      object.getAllActions().has('WebUI::Panel::SetInput')
        ? null
        : 'Missing Web UI input action',
    ];
  },
};
