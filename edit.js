function addNode(node, territoryData, polygonIndex) {
    if (!editedTerritory) return;

    const polygonMarkers = getPolygonMarkers(polygonIndex);
    const localIndex = polygonMarkers.indexOf(node);

    let previousPoint = territoryData.coords[polygonIndex][localIndex === 0 ? territoryData.coords[polygonIndex].length - 1 : localIndex - 1];
    let nextPoint = territoryData.coords[polygonIndex][localIndex];
    let point = getHalfpointPosition(previousPoint, nextPoint);

    let halfpoint = new maplibregl.Marker({
        draggable: true,
        element: document.createElement('div'),
        className: 'halfpoint-marker'
    })
        .setLngLat(getHalfpointPosition(previousPoint, point))
        .addTo(map);

    let newnode = {
        marker: node.halfpoint,
        halfpoint: halfpoint,
        index: localIndex,
        polygonIndex: polygonIndex
    };
    newnode.marker.addClassName('point-marker');
    newnode.marker.removeClassName('halfpoint-marker');

    newnode.marker.on('dragstart', () => {
        nodeDragStart(newnode, territoryData, polygonIndex);
    });

    newnode.marker.on('drag', () => {
        nodeDrag(newnode, territoryData, polygonIndex);
    });

    newnode.marker.on('dragend', () => {
        nodeDragEnd(newnode, territoryData, polygonIndex);
    });

    newnode.marker.getElement().addEventListener('dblclick', (event) => {
        event.stopPropagation();
        nodeDblClick(newnode, territoryData);
    });

    newnode.marker.getElement().addEventListener('click', (event) => {
        event.stopPropagation();
    });

    node.halfpoint = new maplibregl.Marker({
        draggable: true,
        element: document.createElement('div'),
        className: 'halfpoint-marker'
    })
        .setLngLat(getHalfpointPosition(point, nextPoint))
        .addTo(map);

    halfpoint.once('dragstart', () => {
        addNode(newnode, territoryData, polygonIndex);
    });
    node.halfpoint.once('dragstart', () => {
        addNode(node, territoryData, polygonIndex);
    });

    recordChangeset([{
        id: editedTerritory.id,
        data: {
            coords: territoryData.coords.map((polygon) => Array.from(polygon))
        }
    }]);

    territoryData.coords[polygonIndex].splice(localIndex, 0, point);

    polygonMarkers.forEach(marker => {
        if (marker.index >= localIndex) marker.index++;
    });
    newnode.index = localIndex;

    const globalIndex = editedTerritoryMarkers.indexOf(node);
    editedTerritoryMarkers.splice(globalIndex, 0, newnode);

    documentChanged();
    refreshTerritoryGeojson(territoryData);
}

let beforeCoords = null
function nodeDragStart(nodeMarker, territoryData, polygonIndex) {
    if (!editedTerritory) return;

    let changeset = [{
        id: editedTerritory.id,
        data: {
            coords: territoryData.coords.map((polygon) => Array.from(polygon))
        }
    }];

    recordChangeset(changeset);

}

function nodeDblClick(node, territoryData) {
    if (!editedTerritory) return;

    const polygonIndex = node.polygonIndex;
    const polygonMarkers = getPolygonMarkers(polygonIndex);
    const localIndex = polygonMarkers.indexOf(node);
    if (localIndex < 0) return;

    if (polygonMarkers.length <= 3) {
        if (territoryData.coords.length === 1) {
            const territoryIndex = territories.findIndex(territory => territory.id === territoryData.id);

            recordChangeset([{
                index: territoryIndex,
                data: territoryData
            }]);

            deleteTerritory(territoryData);
            documentChanged();
            return;
        }

        recordChangeset([{
            id: territoryData.id,
            data: {
                coords: territoryData.coords.map((polygon) => Array.from(polygon))
            }
        }]);

        for (const marker of polygonMarkers) {
            marker.marker.remove();
            marker.halfpoint.remove();
            editedTerritoryMarkers.splice(editedTerritoryMarkers.indexOf(marker), 1);
        }

        territoryData.coords.splice(polygonIndex, 1);

        for (const marker of editedTerritoryMarkers) {
            if (marker.polygonIndex > polygonIndex) {
                marker.polygonIndex--;
            }
        }

        documentChanged();
        refreshTerritoryGeojson(territoryData);
        updateTerritoriesSource(territoryData);
        selectTerritoryForEditing(territoryData);
        return;
    }

    node.marker.remove();
    node.halfpoint.remove();

    recordChangeset([{
        id: editedTerritory.id,
        data: {
            coords: territoryData.coords.map((polygon) => Array.from(polygon))
        }
    }]);

    territoryData.coords[polygonIndex].splice(localIndex, 1);
    editedTerritoryMarkers.splice(editedTerritoryMarkers.indexOf(node), 1);

    polygonMarkers.splice(localIndex, 1);
    for (let i = localIndex; i < polygonMarkers.length; i++) {
        polygonMarkers[i].index--;
    }

    if (polygonMarkers.length > 0) {
        for (let i = 0; i < polygonMarkers.length; i++) {
            const previousIndex = i === 0 ? polygonMarkers.length - 1 : i - 1;
            polygonMarkers[i].halfpoint.setLngLat(getHalfpointPosition(
                territoryData.coords[polygonIndex][previousIndex],
                territoryData.coords[polygonIndex][i]
            ));
        }
    }

    documentChanged();
    refreshTerritoryGeojson(territoryData);
    updateTerritoriesSource(territoryData);
}


function nodeDrag(node, territoryData, polygonIndex) {
    if (!editedTerritory) return;

    const lngLat = node.marker.getLngLat();
    const polygonMarkers = getPolygonMarkers(polygonIndex);
    const localIndex = polygonMarkers.indexOf(node);
    if (localIndex < 0) return;

    node.index = localIndex;
    editedTerritory.coords[polygonIndex][localIndex] = [lngLat.lng, lngLat.lat];

    const previousMarker = polygonMarkers[localIndex === 0 ? polygonMarkers.length - 1 : localIndex - 1];
    node.halfpoint.setLngLat(getHalfpointPosition(
        editedTerritory.coords[polygonIndex][localIndex === 0 ? polygonMarkers.length - 1 : localIndex - 1],
        [lngLat.lng, lngLat.lat]
    ));

    const nextMarker = polygonMarkers[(localIndex + 1) % polygonMarkers.length];
    nextMarker.halfpoint.setLngLat(getHalfpointPosition(
        editedTerritory.coords[polygonIndex][(localIndex + 1) % polygonMarkers.length],
        [lngLat.lng, lngLat.lat]
    ))

    refreshTerritoryGeojson(territoryData);
    updateTerritoriesSource(territoryData);
}

function nodeDragEnd(node, territoryData, polygonIndex) {
    const lngLat = node.marker.getLngLat();
    const polygonMarkers = getPolygonMarkers(polygonIndex);
    const localIndex = polygonMarkers.indexOf(node);

    if (localIndex >= 0) {
        node.index = localIndex;
        editedTerritory.coords[polygonIndex][localIndex] = [lngLat.lng, lngLat.lat];
    }

    documentChanged();
}