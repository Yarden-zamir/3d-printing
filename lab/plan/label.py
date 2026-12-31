"""Annotate the project settings only. Never post-process the toolpath or its MD5."""
import json
from zipfile import ZipFile, ZIP_DEFLATED

with open('recipe.json', encoding='utf-8') as f:
    recipe = json.load(f)
key = 'Metadata/project_settings.config'
with ZipFile('raw.gcode.3mf') as raw, ZipFile('plate.gcode.3mf', 'x', ZIP_DEFLATED, compresslevel=2) as out:
    for entry in raw.namelist():
        data = raw.read(entry)
        if entry == key:
            settings = json.loads(data)
            settings['different_settings_to_system'] = recipe['labels']
            data = json.dumps(settings, ensure_ascii=False).encode()
        out.writestr(entry, data)
    out.writestr('Metadata/print_plan.json', json.dumps(recipe))
