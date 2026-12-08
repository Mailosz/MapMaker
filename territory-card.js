import { Builder, signal, OxCustomElementBase } from "./ox.js";

function markerLabelForIndex(index) {
    let label = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
        label = String.fromCharCode(65 + (value - 1) % 26) + label;
    }
    return label;
}

class TerritoryCard extends OxCustomElementBase {

    static observedAttributes = ["territory-id", "territory-name", "description", "geojson", "markers", "hidden-layers", "bearing", "center", "zoom", "pitch", "editable", "card-src", "static-image"];

    geojson;
    markerFeatures = [];
    territoryFeatures = [];
    hiddenLayers = [];
    isEditable = null;
    #cardLoad;

    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        
        this.customAttributes.geojson.listen((value) => {
            this.territoryFeatures = value ? JSON.parse(value) : [];
            this.updateGeojson();
        });

        this.customAttributes.markers.listen((value) => {
            const markers = value ? JSON.parse(value) : [];
            this.markerFeatures = markers.map((marker, index) => ({
                type: "Feature",
                geometry: {
                    type: "Point",
                    coordinates: marker.coords
                },
                properties: {
                    markerLabel: markerLabelForIndex(index)
                }
            }));
            this.updateGeojson();
        });

        this.customAttributes["card-src"].listen((value) => {
            fetch(value).then(res => res.text()).then(data => {

                data = data.replace("{{name}}", "<span id='territory-name'>" + this.customAttributes["territory-name"]() + "</span>");
                data = data.replace("{{description}}", "<span id='territory-description'>" + this.customAttributes["description"]() + "</span>");

                this.shadowRoot.innerHTML = data;

                if (this.customAttributes.geojson()) {
                    let mapContainer = this.shadowRoot.getElementById("map-container");
                    this.createMap(mapContainer);
                } else if (this.customAttributes["static-image"]()) {
                    this.setStaticImage(this.customAttributes["static-image"]());
                }
            });
        });

        this.customAttributes["territory-name"].listen((value) => {
            let el = this.shadowRoot.getElementById("territory-name");
            if (el) {
                el.innerText = value;
            }
        });

        this.customAttributes["description"].listen((value) => {
            let el = this.shadowRoot.getElementById("territory-description");
            if (el) {
                el.innerText = value;
            }
        });

        this.customAttributes["static-image"].listen((value) => {
            this.setStaticImage(value);
        });

        this.customAttributes.editable.listen((value) => {
            this.isEditable = value === "true";
        });

        this.customAttributes["hidden-layers"].listen((value) => {
            this.hiddenLayers = value ? JSON.parse(value) : [];
            this.applyHiddenLayers();
        });
    }

    connectedCallback() {
    }

    applyHiddenLayers(mapLoaded = false) {
        if (!this.mapElement || (!mapLoaded && !this.mapElement.loaded())) return;

        for (const layerName of this.hiddenLayers) {
            if (this.mapElement.getLayer(layerName)) {
                this.mapElement.setLayoutProperty(layerName, 'visibility', 'none');
            }
        }

        for (const option of window.visibleLayerOptions || []) {
            for (const layerName of option.layers) {
                if (this.mapElement.getLayer(layerName) && !this.hiddenLayers.includes(layerName)) {
                    this.mapElement.setLayoutProperty(layerName, 'visibility', 'visible');
                }
            }
        }
    }

    updateGeojson() {
        this.geojson = {
            type: "FeatureCollection",
            features: [...this.territoryFeatures, ...this.markerFeatures]
        };

        if (this.mapElement?.loaded()) {
            this.mapElement.getSource("territories-source").setData(this.geojson);
        }
    }

    setStaticImage(imageData) {
        let mapContainer = this.shadowRoot.getElementById("map-container");

        if (mapContainer) {
            mapContainer.innerHTML = `<img src="${imageData}">`;
        }
    }

    createMap(mapContainer) {
        this.mapElement = new maplibregl.Map({
            container: mapContainer,
            style: "style.json",
            center: JSON.parse(this.customAttributes.center()) ?? [22, 50], 
            zoom: JSON.parse(this.customAttributes.zoom()) ?? 9, 
            bearing: JSON.parse(this.customAttributes.bearing()) ?? 0,
            pitch: JSON.parse(this.customAttributes.pitch()) ?? 0,
            interactive: this.isEditable === true
        });

        this.mapElement.on('load', () => {
            if (this.geojson) {
                this.mapElement.getSource("territories-source").setData(this.geojson);
            }
            this.applyHiddenLayers(true);
            this.dispatchEvent(new CustomEvent('loaded', { }));
        });

        this.mapElement.on("movestart", () => {
            this.viewModified();
        });
        this.mapElement.on("rotatestart", () => {
            this.viewModified();
        });
        this.mapElement.on("pitchstart", () => {
            this.viewModified();
        });
        this.mapElement.on("zoomstart", () => {
            this.viewModified();
        });

    }


    viewModified() {
        this.dispatchEvent(new CustomEvent('view-change', { }));
    }


    disconnectedCallback() {
        console.log(`Custom element removed (${this.constructor.name})`);
    }

    adoptedCallback() {
        console.log(`Custom element moved to new document (${this.constructor.name})`);
    }

    getView() {
        return {
            center: this.mapElement.getCenter().toArray(),
            zoom: this.mapElement.getZoom(),
            bearing: this.mapElement.getBearing(),
            pitch: this.mapElement.getPitch()
        };
    }

}


window.customElements.define("territory-card", TerritoryCard);



