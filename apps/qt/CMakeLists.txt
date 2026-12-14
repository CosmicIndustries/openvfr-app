cmake_minimum_required(VERSION 3.21)

project(OpenVFRQt VERSION 0.1.0 LANGUAGES CXX)

include(GNUInstallDirs)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# Qt 6.4 is the baseline available on Debian Bookworm / ROCK 5B images.
find_package(Qt6 6.4 REQUIRED COMPONENTS
    Quick
    QuickControls2
    Location
    Positioning
)
qt_standard_project_setup(REQUIRES 6.4)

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
        Qt6::Location
        Qt6::Positioning
)

install(TARGETS openvfr-qt
    BUNDLE DESTINATION .
    RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
    LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR}
)
