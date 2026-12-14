cmake_minimum_required(VERSION 3.21)

project(OpenVFRQt VERSION 0.1.0 LANGUAGES CXX)

include(GNUInstallDirs)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

find_package(Qt6 6.5 REQUIRED COMPONENTS Quick QuickControls2)
qt_standard_project_setup(REQUIRES 6.5)

find_package(QMapLibre REQUIRED COMPONENTS Core Location)

qt_add_executable(openvfr-qt
    src/main.cpp
)

qt_add_qml_module(openvfr-qt
    URI Cosmic.OpenVFR
    VERSION 1.0
    RESOURCE_PREFIX "/"
    QML_FILES
        qml/Main.qml
)

target_link_libraries(openvfr-qt
    PRIVATE
        Qt6::Quick
        Qt6::QuickControls2
        QMapLibre::Core
        QMapLibre::Location
)

# Installs the MapLibre geoservices plugin and QML module beside the app.
qmaplibre_location_setup_plugins(openvfr-qt)

install(TARGETS openvfr-qt
    BUNDLE DESTINATION .
    RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
    LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR}
)
