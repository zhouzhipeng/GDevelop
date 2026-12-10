/*
 * GDevelop Core
 * Copyright 2008-present Florian Rival (Florian.Rival@gmail.com). All rights
 * reserved. This project is released under the MIT License.
 */
#include "ProjectResourcesCopier.h"
#include <map>
#include "GDCore/CommonTools.h"
#include "GDCore/IDE/AbstractFileSystem.h"
#include "GDCore/IDE/Project/ResourcesMergingHelper.h"
#include "GDCore/Project/Project.h"
#include "GDCore/Tools/Localization.h"
#include "GDCore/Tools/Log.h"
#include "GDCore/IDE/ResourceExposer.h"

using namespace std;

namespace gd {

bool ProjectResourcesCopier::CopyAllResourcesTo(
    gd::Project& originalProject,
    AbstractFileSystem& fs,
    gd::String destinationDirectory,
    bool updateOriginalProject,
    bool preserveAbsoluteFilenames,
    bool preserveDirectoryStructure) {
  if (updateOriginalProject) {
    return gd::ProjectResourcesCopier::AdaptFilePathsAndCopyAllResourcesTo(
        originalProject, fs, destinationDirectory, preserveAbsoluteFilenames,
        preserveDirectoryStructure);
  } else {
    gd::Project clonedProject = originalProject;
    return gd::ProjectResourcesCopier::AdaptFilePathsAndCopyAllResourcesTo(
        clonedProject, fs, destinationDirectory, preserveAbsoluteFilenames,
        preserveDirectoryStructure);
  }
}

bool ProjectResourcesCopier::AdaptFilePathsAndCopyAllResourcesTo(
    gd::Project& project,
    AbstractFileSystem& fs,
    gd::String destinationDirectory,
    bool preserveAbsoluteFilenames,
    bool preserveDirectoryStructure) {

  auto projectDirectory = fs.DirNameFrom(project.GetProjectFile());
  std::cout << "Copying all resources from " << projectDirectory << " to "
            << destinationDirectory << "..." << std::endl;

  // Get the resources to be copied
  gd::ResourcesMergingHelper resourcesMergingHelper(
      project.GetResourcesManager(), fs);
  resourcesMergingHelper.SetBaseDirectory(projectDirectory);
  resourcesMergingHelper.PreserveDirectoriesStructure(
      preserveDirectoryStructure);
  resourcesMergingHelper.PreserveAbsoluteFilenames(preserveAbsoluteFilenames);
  gd::ResourceExposer::ExposeWholeProjectResources(project,
                                                    resourcesMergingHelper);

  if (resourcesMergingHelper.HasInvalidWebFiles()) return false;
  for (const auto& webFile : resourcesMergingHelper.GetWebFiles()) {
    gd::String destination = webFile.second;
    fs.MakeAbsolute(destination, destinationDirectory);
    const auto directory = fs.DirNameFrom(destination);
    if (!fs.DirExists(directory)) fs.MkDir(directory);
    if (!fs.CopyFile(webFile.first, destination)) {
      gd::LogError(_("Unable to copy Web UI file: ") + webFile.first);
      return false;
    }
  }

  // Copy resources
  map<gd::String, gd::String>& resourcesNewFilename =
      resourcesMergingHelper.GetAllResourcesOldAndNewFilename();
  for (map<gd::String, gd::String>::const_iterator it =
           resourcesNewFilename.begin();
       it != resourcesNewFilename.end();
       ++it) {
    if (!it->first.empty()) {
      // Create the destination filename
      gd::String destinationFile = it->second;
      fs.MakeAbsolute(destinationFile, destinationDirectory);

      // Be sure the directory exists
      gd::String dir = fs.DirNameFrom(destinationFile);
      if (!fs.DirExists(dir)) fs.MkDir(dir);

      // We can now copy the file
      if (!fs.CopyFile(it->first, destinationFile)) {
        gd::LogWarning(_("Unable to copy \"") + it->first + _("\" to \"") +
                       destinationFile + _("\"."));
      }
    }
  }

  return true;
}

}  // namespace gd
