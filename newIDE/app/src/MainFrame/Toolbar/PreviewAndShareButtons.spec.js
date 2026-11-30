// @noflow
import * as React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import PreviewAndShareButtons from './PreviewAndShareButtons';
import PreferencesContext, {
  initialPreferences,
} from '../Preferences/PreferencesContext';
import FlatButtonWithSplitMenu from '../../UI/FlatButtonWithSplitMenu';

jest.mock('../../UI/FlatButtonWithSplitMenu', () => () => null);
jest.mock('../../GameplayTests/GameplayTestRunner', () => ({
  useIsGameplayTestRunInProgress: () => false,
}));
jest.mock('../../UI/MaterialUISpecificUtil', () => ({
  blurActiveElementBeforeUiTransition: () => {},
}));

const i18n = {
  _: message => (typeof message === 'string' ? message : message.id),
};

test('local preview actions use the current Open Debug Panel setting', async () => {
  const onNetworkPreview = jest.fn().mockResolvedValue(undefined);
  const onOpenDebugger = jest.fn().mockResolvedValue(undefined);
  const onPreviewWithoutHotReload = jest.fn().mockResolvedValue(undefined);
  const onHotReloadPreview = jest.fn().mockResolvedValue(undefined);
  const PreviewMenu = ({ hasPreviewsRunning = false }) => {
    const [
      openDebugPanelOnLocalPreview,
      setOpenDebugPanelOnLocalPreview,
    ] = React.useState(initialPreferences.values.openDebugPanelOnLocalPreview);

    return (
      <PreferencesContext.Provider
        value={{
          ...initialPreferences,
          values: {
            ...initialPreferences.values,
            openDebugPanelOnLocalPreview,
          },
          setOpenDebugPanelOnLocalPreview,
        }}
      >
        <PreviewAndShareButtons
          canDoNetworkPreview
          isPreviewEnabled
          hasPreviewsRunning={hasPreviewsRunning}
          onNetworkPreview={onNetworkPreview}
          onOpenDebugger={onOpenDebugger}
          onPreviewWithoutHotReload={onPreviewWithoutHotReload}
          onHotReloadPreview={onHotReloadPreview}
          previewState={{}}
        />
      </PreferencesContext.Provider>
    );
  };

  const component = TestRenderer.create(<PreviewMenu />);
  const getPreviewButton = () =>
    component.root.findByType(FlatButtonWithSplitMenu).props;
  const getMenuItem = label =>
    getPreviewButton()
      .buildMenuTemplate(i18n)
      .find(item => item.label === label);

  expect(getMenuItem('Open Debug Panel')).toMatchObject({
    type: 'checkbox',
    checked: true,
  });
  await getMenuItem('Start Local Preview').click();
  expect(onNetworkPreview).toHaveBeenLastCalledWith(true);
  await getPreviewButton().onClick();
  expect(onOpenDebugger).toHaveBeenCalledTimes(1);

  act(() => getMenuItem('Open Debug Panel').click());
  expect(getMenuItem('Open Debug Panel').checked).toBe(false);
  await getMenuItem('Start Local Preview').click();
  expect(onNetworkPreview).toHaveBeenLastCalledWith(false);
  await getPreviewButton().onClick();
  expect(onPreviewWithoutHotReload).toHaveBeenCalledTimes(1);
  expect(onOpenDebugger).toHaveBeenCalledTimes(1);

  act(() => component.update(<PreviewMenu hasPreviewsRunning />));
  await getPreviewButton().onClick();
  expect(onHotReloadPreview).toHaveBeenCalledTimes(1);
  expect(onOpenDebugger).toHaveBeenCalledTimes(1);
});
