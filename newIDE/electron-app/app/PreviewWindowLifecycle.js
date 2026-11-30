const createDebuggerPopOutCloseCoordinator = () => {
  const debuggerWindowIdsKeepingPreviewsOnClose = new Set();

  return {
    keepPreviewsOnClose: debuggerWindowId => {
      debuggerWindowIdsKeepingPreviewsOnClose.add(debuggerWindowId);
    },
    consumeKeepPreviewsOnClose: debuggerWindowId =>
      debuggerWindowIdsKeepingPreviewsOnClose.delete(debuggerWindowId),
  };
};

const getParentWindowIdsWithPreviewOrDebugger = (
  previewParentWindowIds,
  debuggerParentWindowIds
) =>
  Array.from(new Set([...previewParentWindowIds, ...debuggerParentWindowIds]));

module.exports = {
  createDebuggerPopOutCloseCoordinator,
  getParentWindowIdsWithPreviewOrDebugger,
};
