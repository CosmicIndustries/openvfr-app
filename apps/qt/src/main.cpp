#include "OsmMapItem.h"

#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QCoreApplication>
#include <QLoggingCategory>
#include <QUrl>
#include <QtQml/qqml.h>

int main(int argc, char *argv[])
{
    QGuiApplication app(argc, argv);
    QGuiApplication::setApplicationName(QStringLiteral("OpenVFR"));
    QGuiApplication::setApplicationVersion(QStringLiteral("0.1.0"));
    QGuiApplication::setOrganizationName(QStringLiteral("CosmicIndustries"));

    QLoggingCategory::setFilterRules(
        QStringLiteral("qt.network.*.debug=false\n"
                       "qt.positioning.*.debug=false")
    );

    // Explicit registration keeps the C++ type available on Qt 6.4 without
    // relying on generated QML-module self-registration behavior.
    qmlRegisterType<OsmMapItem>(
        "Cosmic.OpenVFR.Native", 1, 0, "OsmMap");

    QQmlApplicationEngine engine;
    QObject::connect(
        &engine,
        &QQmlApplicationEngine::objectCreationFailed,
        &app,
        []() { QCoreApplication::exit(EXIT_FAILURE); },
        Qt::QueuedConnection
    );

    engine.load(QUrl(QStringLiteral("qrc:/Cosmic/OpenVFR/qml/Main.qml")));
    return app.exec();
}
