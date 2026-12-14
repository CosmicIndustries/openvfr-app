#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QCoreApplication>
#include <QLoggingCategory>
#include <QQmlContext>
#include <QtGlobal>

int main(int argc, char *argv[])
{
    QGuiApplication app(argc, argv);
    QGuiApplication::setApplicationName(QStringLiteral("OpenVFR"));
    QGuiApplication::setApplicationVersion(QStringLiteral("0.1.0"));
    QGuiApplication::setOrganizationName(QStringLiteral("CosmicIndustries"));

    QLoggingCategory::setFilterRules(
        QStringLiteral("qt.location.*.debug=true\n"
                       "qt.positioning.*.debug=true")
    );

    QQmlApplicationEngine engine;
    engine.rootContext()->setContextProperty(
        QStringLiteral("openVfrMapUserAgent"),
        QStringLiteral("OpenVFR/0.1.0 (+https://github.com/CosmicIndustries/openvfr-app)")
    );

    QObject::connect(
        &engine,
        &QQmlApplicationEngine::objectCreationFailed,
        &app,
        []() { QCoreApplication::exit(EXIT_FAILURE); },
        Qt::QueuedConnection
    );

    engine.loadFromModule(QStringLiteral("Cosmic.OpenVFR"), QStringLiteral("Main"));
    return app.exec();
}
