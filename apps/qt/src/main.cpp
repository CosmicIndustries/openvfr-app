#include <QGuiApplication>
#include <QLoggingCategory>
#include <QQmlApplicationEngine>
#include <QQuickWindow>
#include <QSGRendererInterface>
#include <QUrl>
#include <QtGlobal>

#include <QMapLibre/Utils>

int main(int argc, char *argv[])
{
    // Match Qt Quick's scene graph backend to the renderer this pinned
    // MapLibre Native Qt build was compiled with (Vulkan or OpenGL on Linux).
    const auto rendererType = QMapLibre::supportedRendererType();
    const auto graphicsApi =
        static_cast<QSGRendererInterface::GraphicsApi>(rendererType);
    QQuickWindow::setGraphicsApi(graphicsApi);

    QLoggingCategory::setFilterRules(
        QStringLiteral("qt.location.*.debug=true\n"
                       "qt.positioning.*.debug=true\n"
                       "maplibre.*.debug=true")
    );

    QGuiApplication app(argc, argv);
    QGuiApplication::setApplicationName(QStringLiteral("OpenVFR"));
    QGuiApplication::setOrganizationName(QStringLiteral("CosmicIndustries"));

    qInfo() << "OpenVFR native renderer:"
            << (rendererType == QMapLibre::Vulkan ? "Vulkan" : "OpenGL")
            << "Qt platform:" << QGuiApplication::platformName();

    QQmlApplicationEngine engine;

    const QString styleUrl = qEnvironmentVariable(
        "OPENVFR_MAP_STYLE_URL",
        QStringLiteral("https://demotiles.maplibre.org/style.json")
    );
    engine.rootContext()->setContextProperty(
        QStringLiteral("openVfrMapStyleUrl"), styleUrl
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
