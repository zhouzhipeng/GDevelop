// @flow
import * as React from 'react';
import {
  type ParameterFieldProps,
  type ParameterFieldInterface,
} from './ParameterFieldCommons';
import StringWithSelectorField from './StringWithSelectorField';
import GenericExpressionField from './GenericExpressionField';
import { getLastObjectParameterValue } from './ParameterMetadataTools';
import getObjectByName from '../../Utils/GetObjectByName';

export default React.forwardRef<ParameterFieldProps, ParameterFieldInterface>(
  function WebUIInputNameField(props, ref) {
    const {
      instructionMetadata,
      instruction,
      expressionMetadata,
      expression,
      parameterIndex,
    } = props;
    const name = getLastObjectParameterValue({
      instructionMetadata,
      instruction,
      expressionMetadata,
      expression,
      parameterIndex,
    });
    const object = name
      ? getObjectByName(
          props.globalObjectsContainer,
          props.objectsContainer,
          name
        )
      : null;
    const choices = new Set<string>();
    if (object && object.getType() === 'WebUI::Panel') {
      const properties = object.getConfiguration().getProperties();
      const resources = props.project.getResourcesManager();
      const isEvent =
        props.parameterMetadata?.getExtraInfo() === 'webUIEventName';
      if (properties.has('entry')) {
        const entry = properties.get('entry').getValue();
        if (resources.hasResource(entry)) {
          try {
            const { webUI } = JSON.parse(
              resources.getResource(entry).getMetadata()
            );
            if (isEvent && Array.isArray(webUI?.events)) {
              for (const eventName of webUI.events) choices.add(eventName);
            } else if (!isEvent && webUI?.inputs) {
              for (const inputName of Object.keys(webUI.inputs))
                choices.add(inputName);
            }
          } catch {
            // A package may omit its interface declaration.
          }
        }
      }
      const variables = object.getVariables();
      if (!isEvent && variables.has('WebUIInputs')) {
        const names = variables.get('WebUIInputs').getAllChildrenNames();
        try {
          for (const inputName of names.toJSArray()) choices.add(inputName);
        } finally {
          names.delete();
        }
      }
    }
    if (!choices.size) {
      return (
        <GenericExpressionField {...props} ref={ref} expressionType="string" />
      );
    }
    return (
      <StringWithSelectorField
        {...props}
        ref={ref}
        choices={[...choices].sort()}
      />
    );
  }
);
