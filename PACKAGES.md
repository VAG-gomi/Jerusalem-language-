# Jerusalem packages v0.14

Local registry, signed packages, detention law:
a package may define modules, never ACT/DELEGATE/ASK.

  publishPackage({name, version, source, registryDir, identity})
    signs name+version+sha256(source) with Ed25519
  installPackage({name, version, registryDir, installDir})
    verifies hash and signature before writing; tamper refused
  listPackages(registryDir)

Installed packages land in packages/<name>.jerusalem and are used
with IMPORT [name] (runtime/codegen importDir, CLI uses packages/).
Next: remote registry, dependency resolution, version ranges.
