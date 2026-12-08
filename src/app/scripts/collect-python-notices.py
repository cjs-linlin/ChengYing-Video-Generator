"""Copy original notices for the frozen backend, without changing environments."""
import importlib.metadata as metadata
import pathlib
import shutil
import sys

destination = pathlib.Path(sys.argv[1])
destination.mkdir(parents=True, exist_ok=False)
names = ['pyinstaller', 'pillow', 'edge-tts', 'aiohttp', 'aiosignal', 'attrs',
         'frozenlist', 'multidict', 'yarl', 'propcache', 'idna', 'certifi',
         'tabulate', 'typing_extensions', 'numpy', 'psutil', 'aiohappyeyeballs',
         'charset_normalizer', 'PyYAML', 'threadpoolctl']
index = []
for name in names:
    package = metadata.distribution(name)
    target = destination / name
    target.mkdir()
    copied = []
    for entry in package.files or []:
        if any(part.lower() in ('licenses', 'license', 'licences') for part in entry.parts) or entry.name.lower().startswith(('license', 'copying', 'notice')):
            source = pathlib.Path(package.locate_file(entry))
            if source.is_file():
                output = target / entry.name
                if output.exists() and output.read_bytes() != source.read_bytes():
                    output = target / ('_'.join(entry.parts))
                shutil.copyfile(source, output)
                copied.append(output.name)
    if not copied:
        # Metadata contains upstream license declaration even where the wheel
        # has no separate license document. Never invent replacement text.
        (target / 'METADATA.txt').write_text(package.read_text('METADATA') or '', encoding='utf-8')
    index.append(f'{package.metadata["Name"]} {package.version}')
python_license = pathlib.Path(sys.base_prefix) / 'LICENSE.txt'
if not python_license.is_file():
    raise FileNotFoundError('Python runtime license missing')
shutil.copyfile(python_license, destination / 'PYTHON-LICENSE.txt')
(destination / 'INDEX.txt').write_text('\n'.join(index) + '\n', encoding='utf-8')
