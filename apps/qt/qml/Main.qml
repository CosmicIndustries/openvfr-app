import QtQuick 6.5
import QtQuick.Controls 6.5
import QtQuick.Layouts 6.5
import QtQuick.Window 6.5
import QtLocation 6.5
import QtPositioning 6.5

import MapLibre 3.0

ApplicationWindow {
    id: window

    width: 1440
    height: 900
    minimumWidth: 900
    minimumHeight: 600
    visible: true
    title: "OpenVFR · Native"

    color: "#10151d"

    property color surface: "#18212c"
    property color surfaceRaised: "#202c39"
    property color foreground: "#e8eef5"
    property color muted: "#91a0b1"
    property color accent: "#66d9c1"

    Plugin {
        id: mapPlugin
        name: "maplibre"

        PluginParameter {
            name: "maplibre.map.styles"
            value: openVfrMapStyleUrl
        }
    }

    header: ToolBar {
        contentHeight: 54

        background: Rectangle {
            color: window.surface
            border.color: "#2b3948"
        }

        RowLayout {
            anchors.fill: parent
            anchors.leftMargin: 18
            anchors.rightMargin: 18
            spacing: 16

            Label {
                text: "OPENVFR"
                color: window.foreground
                font.pixelSize: 17
                font.weight: Font.DemiBold
            }

            Rectangle {
                width: 1
                height: 24
                color: "#405063"
            }

            Label {
                text: "NATIVE FLIGHT ENVIRONMENT"
                color: window.muted
                font.pixelSize: 11
                font.letterSpacing: 1.4
            }

            Item { Layout.fillWidth: true }

            Label {
                text: "QT QUICK  ·  MAPLIBRE NATIVE"
                color: window.accent
                font.pixelSize: 10
                font.letterSpacing: 1.0
            }
        }
    }

    RowLayout {
        anchors.fill: parent
        spacing: 0

        Rectangle {
            Layout.preferredWidth: 260
            Layout.fillHeight: true
            color: window.surface
            border.color: "#2b3948"

            ColumnLayout {
                anchors.fill: parent
                anchors.margins: 18
                spacing: 14

                Label {
                    text: "FLIGHT ENVIRONMENT"
                    color: window.muted
                    font.pixelSize: 11
                    font.weight: Font.DemiBold
                    font.letterSpacing: 1.1
                }

                Label {
                    text: "Native client foundation"
                    color: window.foreground
                    font.pixelSize: 18
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }

                Label {
                    text: "This is the Qt renderer validation build. Aviation layers, route editing, weather, NOTAMs, traffic and account sync will be ported into native modules while the existing API and database remain in place."
                    color: window.muted
                    font.pixelSize: 12
                    wrapMode: Text.WordWrap
                    lineHeight: 1.25
                    Layout.fillWidth: true
                }

                Rectangle {
                    Layout.fillWidth: true
                    height: 1
                    color: "#2b3948"
                }

                Label {
                    text: "MAP STATUS"
                    color: window.muted
                    font.pixelSize: 10
                    font.letterSpacing: 1.0
                }

                Label {
                    text: "MapLibre Native · Qt 3.x"
                    color: window.accent
                    font.pixelSize: 13
                }

                Label {
                    text: "Style URL"
                    color: window.muted
                    font.pixelSize: 10
                }

                Label {
                    text: openVfrMapStyleUrl
                    color: window.foreground
                    font.pixelSize: 10
                    wrapMode: Text.WrapAnywhere
                    Layout.fillWidth: true
                }

                Item { Layout.fillHeight: true }

                Label {
                    text: "Migration target: Linux ARM64 first"
                    color: window.muted
                    font.pixelSize: 10
                    wrapMode: Text.WordWrap
                }
            }
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.fillHeight: true
            color: "#0d1720"
            clip: true

            Plugin {
                id: unusedMapPlugin
                name: "maplibre"
            }

            MapView {
                id: mapView
                anchors.fill: parent
                map.plugin: mapPlugin
                map.center: QtPositioning.coordinate(31.15, -81.49)
                map.zoomLevel: 7
            }

            Rectangle {
                anchors.left: parent.left
                anchors.bottom: parent.bottom
                anchors.margins: 14
                radius: 5
                color: "#dd18212c"
                border.color: "#405063"
                width: statusLabel.implicitWidth + 24
                height: statusLabel.implicitHeight + 16

                Label {
                    id: statusLabel
                    anchors.centerIn: parent
                    text: "NATIVE MAP VIEW  ·  BRUNSWICK, GA"
                    color: window.foreground
                    font.pixelSize: 10
                    font.letterSpacing: 0.8
                }
            }

            Column {
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.margins: 14
                spacing: 6

                Button {
                    text: "+"
                    width: 42
                    height: 42
                    onClicked: mapView.map.zoomLevel = Math.min(20, mapView.map.zoomLevel + 1)
                }

                Button {
                    text: "−"
                    width: 42
                    height: 42
                    onClicked: mapView.map.zoomLevel = Math.max(1, mapView.map.zoomLevel - 1)
                }
            }
        }
    }
}
