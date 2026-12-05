function loadData(data) {

    setProjectName(data.name);

   const list = document.getElementById('territory-list');

    data.groups.forEach(group => {
        group.territories.forEach(territory => {
            const newTerritory = loadTerritory(territory);
            list.appendChild(newTerritory.listElement);
            territories.push(newTerritory);
        });
    });

}

function loadTerritory(territoryJsonData) {

    const id = crypto.randomUUID();


    let newTerritory = {
        id: id,
        number: territoryJsonData.name,
        name: territoryJsonData.desc,
        coords: territoryJsonData.coords,
        markers: (territoryJsonData.markers || []).map(marker => ({
            ...marker,
            coords: Array.from(marker.coords)
        })),
        hiddenLayers: Array.isArray(territoryJsonData.hiddenLayers)
            ? [...territoryJsonData.hiddenLayers]
            : [],
        geojson: {
            "type": "Feature",
            "geometry": {

            },
            "properties": {
                "id": id
            }
        },
        fill: territoryJsonData.fill,
        stroke: territoryJsonData.stroke,
        thickness: territoryJsonData.thickness,
        opacity: territoryJsonData.opacity,
        listElement: null,
        view: territoryJsonData.view,
        visible: territoryJsonData.visible !== false
    };

    createTerritoryVisuals(newTerritory);

    updateTerrritory(newTerritory);

    return newTerritory;
}

function findDrafts() {
    drafts = localStorage.getItem('drafts');

    if (!drafts) {
        drafts = [];
    } else {
        const draftList = document.getElementById('draft-list');

        drafts = JSON.parse(drafts).filter(draft => draft.data).sort((a, b) => b.timestamp - a.timestamp);

        if (drafts.length > 0) {
            for (let draft of drafts) {
                let draftButton = document.createElement('button');
                draftButton.innerHTML = `${draft.data.name}&emsp;${new Date(draft.timestamp).toLocaleString()}`;
                draftButton.onclick = () => {
                    currentDraft = draft;
                    changeProject(draft.data);
                    closePopover(draftButton);
                };

                let div = document.createElement('div');
                div.appendChild(draftButton);

                let deleteButton = document.createElement('button');
                deleteButton.innerText = "Usuń";
                deleteButton.onclick = () => {
                    if (!window.confirm("Czy na pewno chcesz usunąć ten szkic?")) {
                        return;
                    }
                    drafts.splice(drafts.indexOf(draft), 1);
                    localStorage.setItem('drafts', JSON.stringify(drafts));
                    div.remove();
                    if (draftList.firstChild === null) {
                        document.getElementById('draft-popover')?.hidePopover();
                    }
                };
                div.appendChild(deleteButton);
                draftList.appendChild(div);
            }
            document.getElementById('draft-popover')?.showPopover();
        }
    }
    drafts.push(currentDraft);
    localStorage.setItem('drafts', JSON.stringify(drafts));
}

function getJSONtoSave() {
    return {
        v: 1,
        name: currentProjectName,
        groups: [{
            territories: territories.map(t => ({
                name: t.number,
                desc: t.name,
                coords: t.coords,
                markers: t.markers,
                hiddenLayers: t.hiddenLayers,
                fill: t.fill,
                stroke: t.stroke,
                thickness: t.thickness,
                opacity: t.opacity,
                view: t.view
            }))
        }],
    }
}

/**
 * To call after every change in the document - updates the current draft
 */
function documentChanged() {
    updateCurrentDraft();
}

function updateCurrentDraft() {
    currentDraft.timestamp = Date.now();
    currentDraft.data = getJSONtoSave();
    localStorage.setItem('drafts', JSON.stringify(drafts));
}


function save() {
    const data = new Blob([JSON.stringify(getJSONtoSave())], { type: 'application/json' });
    const downloadUrl = URL.createObjectURL(data);
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", downloadUrl);
    downloadAnchorNode.setAttribute("download", currentProjectName ? currentProjectName + ".territory.json" : "territory.json");
    document.body.appendChild(downloadAnchorNode); // required for firefox
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    savedOn = undoStack.length;
}

function load() {
    if (undoStack.length > savedOn && !window.confirm("Wczytanie pliku spowoduje utratę niezapisanych zmian. Kontynuować?")) {
        return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (event) => {
        const file = event.target.files[0];
        const reader = new FileReader();
        reader.onload = (e) => {
            const data = JSON.parse(e.target.result);
            // Handle the loaded data
            changeProject(data);
        };
        reader.readAsText(file);
    };
    input.click();
}

async function changeProject(data) {
    if (!map.loaded()) {
        await new Promise(resolve => {
            map.on('load', () => resolve());
        });
    }

    removeEditingMarkers();
    for (let territory of territories) {
        deleteTerritoryVisuals(territory);
    }
    territories = [];
    loadData(data);
    if (territories.length > 0) {
        selectTerritoryForEditing(territories[0]);

        map.fitBounds(territories.reduce((bounds, territory) => {
            return bounds.extend(territory.coords[0].reduce((bounds, coord) => {
                return bounds.extend(coord);
            }, new maplibregl.LngLatBounds(territory.coords[0][0], territory.coords[0][0])));
        }, new maplibregl.LngLatBounds(territories[0].coords[0][0], territories[0].coords[0][0])),
            {
                padding: 100
            });

    }
    undoStack = [];
    redoStack = [];
    savedOn = 0;
}
