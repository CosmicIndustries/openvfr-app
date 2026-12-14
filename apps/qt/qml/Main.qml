import QtQuick 6.4
import QtQuick.Controls 6.4
import QtQuick.Layouts 6.4
import QtQuick.Window 6.4
import Cosmic.OpenVFR.Native 1.0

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
    property color foreground: "#e8eef5"
    property color muted: "#91a0b1"
    property color accent: "#66d9c1"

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
                text: "QT QUICK  ·  OSM RASTER TILES"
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
                    text: "Native OSM map foundation"
                    color: window.foreground
                    font.pixelSize: 18
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }

                Label {
                    text: "OpenStreetMap raster tiles are drawn directly by a Qt Quick map item. OpenVFR aviation data will be added as separate native layers."
                    color: window.muted
                    font.pixelSize: 12
                    wrapMode: Text.WordWrap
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
                    text: map.errorString.length > 0
                          ? map.errorString
                          : (map.mapReady ? "OSM map ready" : "Loading visible map tiles…")
                    color: map.errorString.length > 0 ? "#fca5a5" : window.accent
                    font.pixelSize: 13
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }

                Label {
                    text: "Center: " + map.centerLatitude.toFixed(4)
                          + ", " + map.centerLongitude.toFixed(4)
                    color: window.muted
                    font.pixelSize: 11
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }

                Label {
                    text: "Zoom: " + map.zoomLevel.toFixed(1)
                    color: window.muted
                    font.pixelSize: 11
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
            color: "#d9e2e8"
            clip: true

            OsmMap {
                id: map
                anchors.fill: parent
                centerLatitude: 31.15
                centerLongitude: -81.49
                zoomLevel: 9.0

                PinchHandler {
                    id: pinch
                    target: null
                    onScaleChanged: (delta) => map.zoomBy(Math.log2(delta))
                    grabPermissions: PointerHandler.TakeOverForbidden
                }

                WheelHandler {
                    id: wheel
                    acceptedDevices: Qt.platform.pluginName === "cocoa" || Qt.platform.pluginName === "wayland"
                                     ? PointerDevice.Mouse | PointerDevice.TouchPad
                                     : PointerDevice.Mouse
                    onWheel: (event) => {
                        if (event.angleDelta.y !== 0)
                            map.zoomBy(event.angleDelta.y / 120)
                    }
                }

                DragHandler {
                    id: drag
                    target: null
                    onTranslationChanged: (delta) => map.pan(-delta.x, -delta.y)
                }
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

            Rectangle {
                anchors.right: parent.right
                anchors.bottom: parent.bottom
                anchors.margins: 14
                radius: 4
                color: "#dd18212c"
                border.color: "#405063"
                width: attribution.implicitWidth + 18
                height: attribution.implicitHeight + 12

                Text {
                    id: attribution
                    anchors.centerIn: parent
                    text: '<a href="https://www.openstreetmap.org/copyright" style="color:#e8eef5">© OpenStreetMap contributors</a>'
                    textFormat: Text.RichText
                    font.pixelSize: 11
                    onLinkActivated: (link) => Qt.openUrlExternally(link)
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
                    onClicked: map.zoomBy(1)
                }

                Button {
                    text: "−"
                    width: 42
                    height: 42
                    onClicked: map.zoomBy(-1)
                }
            }
        }
    }
}
