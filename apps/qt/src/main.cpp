#include "OsmMapItem.h"

#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QCoreApplication>
#include <QLoggingCategory>
#include <QUrl>
#include <QtQml>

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

    qmlRegisterType<OsmMapItem>("Cosmic.OpenVFR.Native", 1, 0, "OsmMap");

    QQmlApplicationEngine engine;
    QObject::connect(
        &engine,
        &QQmlApplicationEngine::objectCreationFailed,
        &app,
        []() { QCoreApplication::exit(EXIT_FAILURE); },
        Qt::QueuedConnection
    );

    // Load from the compiled QML resource tree. This works on Qt 6.4.
    engine.load(QUrl(QStringLiteral("qrc:/Cosmic/OpenVFR/qml/Main.qml")));
    return app.exec();
}
