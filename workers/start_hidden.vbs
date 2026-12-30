Set WshShell = CreateObject("WScript.Shell")
Set Env = WshShell.Environment("Process")
Env("GPU_WORKER_TOKEN") = "16c43dfdad428b84a738cb07cc7098afb80b5c266fb9cc3037d8c17155d35275a1b22b4227211eaf3df4e3846938efe60e77eade051492f07e7083847b7d57a7"
Env("GPU_WORKER_PORT") = "8090"
WshShell.CurrentDirectory = "C:\workers"
WshShell.Run """C:\Users\Admin00\AppData\Local\Programs\Python\Python310\pythonw.exe"" ""C:\workers\gpu_worker_agent.py""", 0, False
