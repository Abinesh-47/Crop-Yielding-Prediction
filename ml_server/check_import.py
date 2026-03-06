import importlib,traceback
try:
    importlib.import_module('app')
    print('app imported successfully')
except Exception:
    traceback.print_exc()
    raise
