# Runs right after project(EXE_Lithtech). No renderer is enabled for the web build yet;
# the null renderer implements rdll_RenderDLLSetup. The target exists only at the end of the directory.
cmake_language(DEFER CALL target_sources EXE_Lithtech PRIVATE
  "${CMAKE_SOURCE_DIR}/runtime/render_a/src/sys/nulldib/nullrender.cpp")
