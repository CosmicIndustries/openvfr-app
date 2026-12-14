cmake_minimum_required(VERSION 3.21)

project(OpenVFRQt VERSION 0.1.0 LANGUAGES CXX)

include(GNUInstallDirs)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# Qt 6.4 modules available in the ROCK 5B development image.
# The OSM renderer is implemented with Qt Quick + Qt Network; Qt Location
# is intentionally not required.
find_package(Qt6 6.4 REQUIRED COMPONENTS
    Quick
    QuickControls2
    Network
)
qt_standard_project_setup(REQUIRES 6.4)

qt_add_executable(openvfr-qt
    src/main.cpp
)

# The generated QML type-registration source includes OsmMapItem.h by name.
# Add its source directory to the target include path so that generated code
# and the map implementation resolve the same header.
target_include_directories(openvfr-qt PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
)

qt_add_qml_module(openvfr-qt
    URI Cosmic.OpenVFR
    VERSION 1.0
    RESOURCE_PREFIX "/"
    SOURCES
        src/OsmMapItem.cpp
        src/OsmMapItem.h
    QML_FILES
        qml/Main.qml
)

target_link_libraries(openvfr-qt
    PRIVATE
        Qt6::Quick
        Qt6::QuickControls2
        Qt6::Network
)

install(TARGETS openvfr-qt
    BUNDLE DESTINATION .
    RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
    LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR}
)
