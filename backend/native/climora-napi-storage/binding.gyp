{
  "targets": [
    {
      "target_name": "climora_napi_storage",
      "sources": [ "src/storage_native.c" ],
      "cflags": [ "-Wall", "-Wextra", "-O2", "-D_GNU_SOURCE" ],
      "conditions": [
        ['OS=="linux"', {
          "defines": [ "_GNU_SOURCE" ]
        }]
      ]
    }
  ]
}

