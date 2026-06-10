var device = null;
var downloadImage = null;
(function () {
    'use strict';

    function hex4(n) {
        let s = n.toString(16)
        while (s.length < 4) {
            s = '0' + s;
        }
        return s;
    }

    function hexAddr8(n) {
        let s = n.toString(16)
        while (s.length < 8) {
            s = '0' + s;
        }
        return "0x" + s;
    }

    function niceSize(n) {
        const gigabyte = 1024 * 1024 * 1024;
        const megabyte = 1024 * 1024;
        const kilobyte = 1024;
        if (n >= gigabyte) {
            return n / gigabyte + "GiB";
        } else if (n >= megabyte) {
            return n / megabyte + "MiB";
        } else if (n >= kilobyte) {
            return n / kilobyte + "KiB";
        } else {
            return n + "B";
        }
    }

    function formatDFUSummary(device) {
        const vid = hex4(device.device_.vendorId);
        const pid = hex4(device.device_.productId);
        const name = device.device_.productName;

        let mode = "Unknown"
        if (device.settings.alternate.interfaceProtocol == 0x01) {
            mode = "Runtime";
        } else if (device.settings.alternate.interfaceProtocol == 0x02) {
            mode = "DFU";
        }

        const cfg = device.settings.configuration.configurationValue;
        const intf = device.settings["interface"].interfaceNumber;
        const alt = device.settings.alternate.alternateSetting;
        const serial = device.device_.serialNumber;
        let info = `${mode}: [${vid}:${pid}] cfg=${cfg}, intf=${intf}, alt=${alt}, name="${name}" serial="${serial}"`;
        return info;
    }

    function formatDFUInterfaceAlternate(settings) {
        let mode = "Unknown"
        if (settings.alternate.interfaceProtocol == 0x01) {
            mode = "Runtime";
        } else if (settings.alternate.interfaceProtocol == 0x02) {
            mode = "DFU";
        }

        const cfg = settings.configuration.configurationValue;
        const intf = settings["interface"].interfaceNumber;
        const alt = settings.alternate.alternateSetting;
        const name = (settings.name) ? settings.name : "UNKNOWN";

        return `${mode}: cfg=${cfg}, intf=${intf}, alt=${alt}, name="${name}"`;
    }

    async function fixInterfaceNames(device_, interfaces) {
        // Check if any interface names were not read correctly
        if (interfaces.some(intf => (intf.name == null))) {
            // Manually retrieve the interface name string descriptors
            let tempDevice = new dfu.Device(device_, interfaces[0]);
            await tempDevice.device_.open();
            await tempDevice.device_.selectConfiguration(1);
            let mapping = await tempDevice.readInterfaceNames();
            await tempDevice.close();

            for (let intf of interfaces) {
                if (intf.name === null) {
                    let configIndex = intf.configuration.configurationValue;
                    let intfNumber = intf["interface"].interfaceNumber;
                    let alt = intf.alternate.alternateSetting;
                    intf.name = mapping[configIndex][intfNumber][alt];
                }
            }
        }
    }

    function populateInterfaceList(form, device_, interfaces) {
        let old_choices = Array.from(form.getElementsByTagName("div"));
        for (let radio_div of old_choices) {
            form.removeChild(radio_div);
        }

        let button = form.getElementsByTagName("button")[0];

        for (let i = 0; i < interfaces.length; i++) {
            let radio = document.createElement("input");
            radio.type = "radio";
            radio.name = "interfaceIndex";
            radio.value = i;
            radio.id = "interface" + i;
            radio.required = true;

            let label = document.createElement("label");
            label.textContent = formatDFUInterfaceAlternate(interfaces[i]);
            label.className = "radio"
            label.setAttribute("for", "interface" + i);

            let div = document.createElement("div");
            div.appendChild(radio);
            div.appendChild(label);
            form.insertBefore(div, button);
        }
    }

    function getDFUDescriptorProperties(device) {
        // Attempt to read the DFU functional descriptor
        // TODO: read the selected configuration's descriptor
        return device.readConfigurationDescriptor(0).then(
            data => {
                let configDesc = dfu.parseConfigurationDescriptor(data);
                let funcDesc = null;
                let configValue = device.settings.configuration.configurationValue;
                if (configDesc.bConfigurationValue == configValue) {
                    for (let desc of configDesc.descriptors) {
                        if (desc.bDescriptorType == 0x21 && desc.hasOwnProperty("bcdDFUVersion")) {
                            funcDesc = desc;
                            break;
                        }
                    }
                }

                if (funcDesc) {
                    return {
                        WillDetach: ((funcDesc.bmAttributes & 0x08) != 0),
                        ManifestationTolerant: ((funcDesc.bmAttributes & 0x04) != 0),
                        CanUpload: ((funcDesc.bmAttributes & 0x02) != 0),
                        CanDnload: ((funcDesc.bmAttributes & 0x01) != 0),
                        TransferSize: funcDesc.wTransferSize,
                        DetachTimeOut: funcDesc.wDetachTimeOut,
                        DFUVersion: funcDesc.bcdDFUVersion
                    };
                } else {
                    return {};
                }
            },
            error => { }
        );
    }

    // Current log div element to append to
    let logContext = null;

    function setLogContext(div) {
        logContext = div;
    };

    function clearLog(context) {
        if (typeof context === 'undefined') {
            context = logContext;
        }
        if (context) {
            context.innerHTML = "";
        }
    }

    function logDebug(msg) {
        console.log(msg);
    }

    function logInfo(msg) {
        if (logContext) {
            let info = document.createElement("p");
            info.className = "info";
            info.textContent = msg;
            logContext.appendChild(info);
        }
    }

    function logWarning(msg) {
        if (logContext) {
            let warning = document.createElement("p");
            warning.className = "warning";
            warning.textContent = msg;
            logContext.appendChild(warning);
        }
    }

    function logError(msg) {
        if (logContext) {
            let error = document.createElement("p");
            error.className = "error";
            error.textContent = msg;
            logContext.appendChild(error);
        }
    }

    function logProgress(done, total) {
        //if (logContext) {
        let progressBar = null;
        if (readyStatus.lastChild != null && readyStatus.lastChild.tagName.toLowerCase() == "progress") {
            progressBar = readyStatus.lastChild;
        }
        if (!progressBar) {
            progressBar = document.createElement("progress");
            readyStatus.appendChild(progressBar);
        }
        progressBar.value = done;
        if (typeof total !== 'undefined') {
            progressBar.max = total;
        }
        //}
    }

    let unknownVersionString = "0.9.7-orig";

    let audioDeviceSettings = {
        channelConfiguration: 0
    };

    function getChannelConfigOptions(pid) {
        if ((pid & 0xFFE0) === 0x7F00) {
            return [
                { value: 0, label: "Master channel first" },
                { value: 1, label: "Master channel last" }
            ];
        }
        if ((pid & 0xFFE0) === 0x7F80) {
            return [
                { value: 0, label: "Processed audio first" },
                { value: 1, label: "AUX audio first" }
            ];
        }
        return null;
    }

    function showAudioDeviceSettings(pid) {
        const div = document.getElementById('audioDeviceSettingsDiv');
        const select = document.getElementById('channelConfig');
        const options = getChannelConfigOptions(pid);
        if (!options) {
            div.style.display = 'none';
            return;
        }
        select.innerHTML = '';
        for (const opt of options) {
            const el = document.createElement('option');
            el.value = opt.value;
            el.textContent = opt.label;
            select.appendChild(el);
        }
        select.value = audioDeviceSettings.channelConfiguration;
        div.style.display = '';
    }

    function showVersionInfo(currentVersion, updateVersion, extraMessage) {
        currentVersionInfo.innerHTML = "";
        let info = document.createElement("p");
        info.className = "info";
        let shortVersion = currentVersion.split("-")[0];
        info.innerHTML = "Current version: <span onclick='this.innerHTML=\"" + currentVersion + "\";'>" + shortVersion + "</span>";
        if (updateVersion != null) {
            let shortUpdateVersion = updateVersion[0].split("-")[0];
            info.innerHTML += "<br><b>Update available: <span onclick='this.innerHTML=\"" + updateVersion[0] + "\";'>" + shortUpdateVersion + "</span></b>";
        }
        if (extraMessage != null) {
            info.innerHTML += "<br>" + extraMessage;
        }
        currentVersionInfo.appendChild(info);
    }

    function findUpdate(pid, currentVersion) {
        return update_version_info.for_pid(pid).find_version(currentVersion);
    }

    async function checkUpdate(pid, currentVersion) {
        showVersionInfo(currentVersion, null, "Looking for update...");
        let updateVersion = findUpdate(pid, currentVersion);
        try {
            if (updateVersion != null) {
                let result = await downloadImage(updateVersion[1]);
                if (result) {
                    showVersionInfo(currentVersion, updateVersion);
                    return;
                }
            }
        }
        catch (e) {
            console.log(e);
        }
        showVersionInfo(currentVersion, null, "No update available");
    }

    document.addEventListener('DOMContentLoaded', event => {
        let connectButton = document.querySelector("#connect");
        //let detachButton = document.querySelector("#detach");
        let downloadButton = document.querySelector("#download");
        //let uploadButton = document.querySelector("#upload");
        let statusDisplay = document.querySelector("#status");
        let infoDisplay = document.querySelector("#usbInfo");
        let dfuDisplay = document.querySelector("#dfuInfo");
        let vidField = document.querySelector("#vid");
        let interfaceDialog = document.querySelector("#interfaceDialog");
        let interfaceForm = document.querySelector("#interfaceForm");
        let interfaceSelectButton = document.querySelector("#selectInterface");

        let searchParams = new URLSearchParams(window.location.search);
        let fromLandingPage = false;
        let vid = 0;
        let pid = 0;
        // Set the vendor ID from the landing page URL
        if (searchParams.has("vid")) {
            const vidString = searchParams.get("vid");
            try {
                if (vidString.toLowerCase().startsWith("0x")) {
                    vid = parseInt(vidString, 16);
                } else {
                    vid = parseInt(vidString, 10);
                }
                vidField.value = "0x" + hex4(vid).toUpperCase();
                fromLandingPage = true;
            } catch (error) {
                console.log("Bad VID " + vidString + ":" + error);
            }
        }
        vidField.value = "0xAA54";
        vid = parseInt(vidField.value, 16);

        // Grab the serial number from the landing page
        let serial = "";
        if (searchParams.has("serial")) {
            serial = searchParams.get("serial");
            // Workaround for Chromium issue 339054
            if (window.location.search.endsWith("/") && serial.endsWith("/")) {
                serial = serial.substring(0, serial.length - 1);
            }
            fromLandingPage = true;
        }

        function hideDownloadLinks() {
            let downloadLinks = document.querySelectorAll(".selectImage");
            downloadLinks.forEach((link) => {
                link.style.display = 'none';
            });
        }

        function showDownloadLinks() {
            let downloadLinks = document.querySelectorAll(".selectImage");
            downloadLinks.forEach((link) => {
                link.style.display = 'inline';
            });
        }

        let configForm = document.querySelector("#configForm");

        //let transferSizeField = document.querySelector("#transferSize");
        //let transferSize = parseInt(transferSizeField.value);
        let transferSize = 1024;

        //let dfuseStartAddressField = document.querySelector("#dfuseStartAddress");
        //let dfuseUploadSizeField = document.querySelector("#dfuseUploadSize");

        let firmwareFileField = document.querySelector("#firmwareFile");
        let firmwareFile = null;

        let downloadLog = document.querySelector("#downloadLog");
        let uploadLog = document.querySelector("#uploadLog");
        let readyStatus = document.querySelector("#readyStatus");

        let manifestationTolerant = true;

        //let device;

        function clearReadyStatus() {
            readyStatus.innerHTML = "";
        }

        function setReadyStatus(message) {
            let readyStatusField = document.querySelectorAll("#readyStatus");
            let span = document.createElement("span");
            span.textContent = message;
            span.onclick = function () {
                downloadLog.style.display = "";
            }
            readyStatus.appendChild(span);
        }

        function onDisconnect(reason) {
            if (reason) {
                statusDisplay.textContent = reason;
            }

            connectButton.textContent = "Connect";
            infoDisplay.textContent = "";
            dfuDisplay.textContent = "";
            //detachButton.disabled = true;
            //uploadButton.disabled = true;
            downloadButton.disabled = true;
            firmwareFileField.disabled = true;
            hideDownloadLinks();
            document.getElementById('audioDeviceSettingsDiv').style.display = 'none';
        }

        function onUnexpectedDisconnect(event) {
            if (device !== null && device.device_ !== null) {
                if (device.device_ === event.device) {
                    device.disconnected = true;
                    onDisconnect("Device disconnected");
                    currentVersionInfo.innerHTML = "";
                    device = null;
                }
            }
        }

        async function connect(device) {
            try {
                await device.open();
            } catch (error) {
                onDisconnect(error);
                throw error;
            }

            // Attempt to parse the DFU functional descriptor
            let desc = {};
            try {
                desc = await getDFUDescriptorProperties(device);
            } catch (error) {
                onDisconnect(error);
                throw error;
            }

            let memorySummary = "";
            if (desc && Object.keys(desc).length > 0) {
                device.properties = desc;
                let info = `WillDetach=${desc.WillDetach}, ManifestationTolerant=${desc.ManifestationTolerant}, CanUpload=${desc.CanUpload}, CanDnload=${desc.CanDnload}, TransferSize=${desc.TransferSize}, DetachTimeOut=${desc.DetachTimeOut}, Version=${hex4(desc.DFUVersion)}`;
                dfuDisplay.textContent += "\n" + info;
                //transferSizeField.value = desc.TransferSize;
                transferSize = desc.TransferSize;
                if (desc.CanDnload) {
                    manifestationTolerant = desc.ManifestationTolerant;
                }

                if (device.settings.alternate.interfaceProtocol == 0x02) {
                    if (!desc.CanUpload) {
                        //uploadButton.disabled = true;
                        //dfuseUploadSizeField.disabled = true;
                    }
                    if (!desc.CanDnload) {
                        downloadButton.disabled = true;
                    }
                }

                if (desc.DFUVersion == 0x011a && device.settings.alternate.interfaceProtocol == 0x02) {
                    device = new dfuse.Device(device.device_, device.settings);
                    if (device.memoryInfo) {
                        let totalSize = 0;
                        for (let segment of device.memoryInfo.segments) {
                            totalSize += segment.end - segment.start;
                        }
                        memorySummary = `Selected memory region: ${device.memoryInfo.name} (${niceSize(totalSize)})`;
                        for (let segment of device.memoryInfo.segments) {
                            let properties = [];
                            if (segment.readable) {
                                properties.push("readable");
                            }
                            if (segment.erasable) {
                                properties.push("erasable");
                            }
                            if (segment.writable) {
                                properties.push("writable");
                            }
                            let propertySummary = properties.join(", ");
                            if (!propertySummary) {
                                propertySummary = "inaccessible";
                            }

                            memorySummary += `\n${hexAddr8(segment.start)}-${hexAddr8(segment.end - 1)} (${propertySummary})`;
                        }
                    }
                }
            }

            // Bind logging methods
            device.logDebug = logDebug;
            device.logInfo = logInfo;
            device.logWarning = logWarning;
            device.logError = logError;
            device.logProgress = logProgress;

            // Clear logs
            clearLog(uploadLog);
            clearLog(downloadLog);

            // Display basic USB information
            statusDisplay.textContent = '';
            connectButton.textContent = 'Disconnect';
            infoDisplay.textContent = (
                "Name: " + device.device_.productName + "\n" +
                "MFG: " + device.device_.manufacturerName + "\n" +
                "Serial: " + device.device_.serialNumber + "\n"
            );

            // Display basic dfu-util style info
            dfuDisplay.textContent = formatDFUSummary(device) + "\n" + memorySummary;

            // Update buttons based on capabilities
            if (device.settings.alternate.interfaceProtocol == 0x01) {
                // Runtime
                //detachButton.disabled = false;
                //uploadButton.disabled = true;
                downloadButton.disabled = true;
                firmwareFileField.disabled = true;
                hideDownloadLinks;
            } else {
                // DFU
                //detachButton.disabled = true;
                //uploadButton.disabled = false;
                //downloadButton.disabled = false;
                firmwareFileField.disabled = false;
                showDownloadLinks();
            }

            if (device.memoryInfo) {
                //let dfuseFieldsDiv = document.querySelector("#dfuseFields")
                //dfuseFieldsDiv.hidden = false;
                //dfuseStartAddressField.disabled = false;
                //dfuseUploadSizeField.disabled = false;
                //let segment = device.getFirstWritableSegment();
                //if (segment) {
                device.startAddress = segment.start;
                //dfuseStartAddressField.value = "0x" + segment.start.toString(16);
                const maxReadSize = device.getMaxReadSize(segment.start);
                //dfuseUploadSizeField.value = maxReadSize;
                //dfuseUploadSizeField.max = maxReadSize;
                //}
            } else {
                //let dfuseFieldsDiv = document.querySelector("#dfuseFields")
                //dfuseFieldsDiv.hidden = true;
                //dfuseStartAddressField.disabled = true;
                //dfuseUploadSizeField.disabled = true;
            }

            return device;
        }

        async function getVersion() {
            if (!device || !device.device_.opened) {
                onDisconnect();
                device = null;
                return null;

            } else {
                setLogContext(uploadLog);
                clearLog(uploadLog);
                try {
                    let status = await device.getStatus();
                    if (status.state == dfu.dfuERROR) {
                        await device.clearStatus();
                    }
                } catch (error) {
                    device.logWarning("Failed to clear status");
                }

                let maxSize = 256;

                try {
                    const blob = await device.do_upload(transferSize, maxSize);
                    var blobData = await blob.bytes();
                    const fullString = String.fromCharCode.apply(null, blobData);
                    const nullIdx = fullString.indexOf('\0');
                    let versionString = nullIdx !== -1 ? fullString.slice(0, nullIdx) : fullString;
                    if (versionString === false) { versionString = unknownVersionString; }
                    audioDeviceSettings.channelConfiguration = blobData.length > 64 ? blobData[64] : 0;
                    return versionString;
                    //saveAs(blob, "firmware.bin");
                } catch (error) {
                    logError(error);
                }

                setLogContext(null);
            }

            return unknownVersionString;
        }

        async function saveAudioDeviceSettings() {
            const select = document.getElementById('channelConfig');
            const newValue = parseInt(select.value);

            // Build a 256-byte settings block:
            //   bytes 0-3: magic word 0x605f8000 (little-endian)
            //   byte 4:    channelConfiguration
            //   rest:      zeros
            const buf = new ArrayBuffer(256);
            const view = new DataView(buf);
            view.setUint32(0, 0x605f8000, true);
            view.setUint8(4, newValue);

            setLogContext(uploadLog);
            clearLog(uploadLog);
            try {
                let status = await device.getStatus();
                if (status.state == dfu.dfuERROR) {
                    await device.clearStatus();
                }
            } catch (error) {
                device.logWarning("Failed to clear status");
            }

            await device.do_download(transferSize, buf, manifestationTolerant).then(
                () => {
                    audioDeviceSettings.channelConfiguration = newValue;
                    logInfo('Audio settings saved.');
                    setLogContext(null);
                },
                error => {
                    logError('Failed to save audio settings: ' + error);
                    setLogContext(null);
                }
            );
        }


        function autoConnect(vid, serial) {
            dfu.findAllDfuInterfaces().then(
                async dfu_devices => {
                    let matching_devices = [];
                    for (let dfu_device of dfu_devices) {
                        if (serial) {
                            if (dfu_device.device_.serialNumber == serial) {
                                matching_devices.push(dfu_device);
                            }
                        } else if (dfu_device.device_.vendorId == vid) {
                            matching_devices.push(dfu_device);
                        }
                    }

                    if (matching_devices.length == 0) {
                        statusDisplay.textContent = 'No device found.';
                    } else {
                        if (matching_devices.length == 1) {
                            statusDisplay.textContent = 'Connecting...';
                            device = matching_devices[0];
                            device = await connect(device);
                        } else {
                            statusDisplay.textContent = "Multiple DFU interfaces found.";
                        }
                        vidField.value = "0x" + hex4(matching_devices[0].device_.vendorId).toUpperCase();
                        vid = matching_devices[0].device_.vendorId;
                        pid = matching_devices[0].device_.productId;
                    }

                    let version = await getVersion();
                    if (version != null) {
                        device.firmwareVersion = version;
                        infoDisplay.textContent = infoDisplay.textContent + "Firmware version: " + device.firmwareVersion + "\n";
                        checkUpdate(pid, device.firmwareVersion);
                        showAudioDeviceSettings(pid);
                    }
                }
            );
        }

        var makeCRCTable = function () {
            var c;
            var crcTable = [];
            for (var n = 0; n < 256; n++) {
                c = n;
                for (var k = 0; k < 8; k++) {
                    c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
                }
                crcTable[n] = c;
            }
            return crcTable;
        }

        var crc32 = function (dataview) {
            var crcTable = window.crcTable || (window.crcTable = makeCRCTable());
            var crc = 0 ^ (-1);

            for (var i = 0; i < dataview.byteLength; i++) {
                crc = (crc >>> 8) ^ crcTable[(crc ^ dataview.getUint8(i)) & 0xFF];
            }

            return (crc ^ (-1)) >>> 0;
        };

        function copy(src) {
            var dst = new ArrayBuffer(src.byteLength);
            new Uint8Array(dst).set(new Uint8Array(src));
            return dst;
        }

        var last_crc = 0;

        function validate_crc(buffer) {
            let view = new DataView(buffer);

            var size_offset = 0;
            var crc_offset = 0;

            if (view.getUint32(0, true) == 0x20008000) {
                size_offset = 0x180;
                crc_offset = 0x184;
            }
            else if (view.getUint32(0, true) == 0x2001f800) {
                size_offset = 0x29c;
                crc_offset = 0x2a0;
            }
            else if (view.getUint32(0, true) == 0x605FFE00) {
                if (view.byteLength != 256) return false;
                return true;
            }

            let size = view.getUint32(size_offset, true);
            let crc = view.getUint32(crc_offset, true);

            if (size != view.byteLength) return false;

            let duplicate = copy(buffer);
            let duplview = new DataView(duplicate);
            duplview.setUint32(crc_offset, 0);
            let crc_calc = crc32(duplview);
            last_crc = crc;
            return (crc == crc_calc);
        }

        vidField.addEventListener("change", function () {
            vid = parseInt(vidField.value, 16);
        });

        document.getElementById('saveAudioSettings').addEventListener('click', function () {
            saveAudioDeviceSettings();
        });

        /*transferSizeField.addEventListener("change", function() {
            transferSize = parseInt(transferSizeField.value);
        });*/

        /*dfuseStartAddressField.addEventListener("change", function(event) {
            const field = event.target;
            let address = parseInt(field.value, 16);
            if (isNaN(address)) {
                field.setCustomValidity("Invalid hexadecimal start address");
            } else if (device && device.memoryInfo) {
                if (device.getSegment(address) !== null) {
                    device.startAddress = address;
                    field.setCustomValidity("");
                    //dfuseUploadSizeField.max = device.getMaxReadSize(address);
                } else {
                    field.setCustomValidity("Address outside of memory map");
                }
            } else {
                field.setCustomValidity("");
            }
        });*/

        downloadImage = async function (url) {
            firmwareFile = null;
            clearReadyStatus();

            clearLog();
            logInfo("Downloading...");

            const response = await fetch(url);
            if (!response.ok) {
                clearLog();
                logInfo("Download failed");
                setReadyStatus("File download failed")
                return false;
            }

            const data = await response.arrayBuffer();
            let crcCheck = validate_crc(data);
            setLogContext(downloadLog);
            clearLog();
            const filename = new URL(url, window.location.href).pathname.split('/').pop();
            logInfo("Selected: " + filename);
            if (crcCheck) {
                logInfo("CRC ok, ready to update (CRC: " + last_crc.toString(16) + ")");
                downloadButton.disabled = false;
                setReadyStatus("Ready to update")
            }
            else {
                logInfo("CRC mismatch, check image file");
                downloadButton.disabled = true;
                setReadyStatus("Update file error")
            }
            //logContext.scrollIntoView();
            setLogContext(null);
            firmwareFile = data;

            return true;
        }

        let downloadLinks = document.querySelectorAll(".selectImage");
        downloadLinks.forEach((link) => {
            const url = link.href;
            link.addEventListener('click', function () {
                downloadImage(url);
            });
            link.href = "#";
        });

        connectButton.addEventListener('click', function () {
            if (device) {
                device.close().then(onDisconnect);
                device = null;
            } else {
                let filters = [];
                if (serial) {
                    filters.push({ 'serialNumber': serial });
                } else if (vid) {
                    filters.push({ 'vendorId': vid });
                }
                navigator.usb.requestDevice({ 'filters': filters }).then(
                    async selectedDevice => {
                        let interfaces = dfu.findDeviceDfuInterfaces(selectedDevice);
                        if (interfaces.length == 0) {
                            console.log(selectedDevice);
                            statusDisplay.textContent = "The selected device does not have any USB DFU interfaces.";
                        } else if (interfaces.length == 1) {
                            await fixInterfaceNames(selectedDevice, interfaces);
                            device = await connect(new dfu.Device(selectedDevice, interfaces[0]));
                        } else {
                            await fixInterfaceNames(selectedDevice, interfaces);
                            populateInterfaceList(interfaceForm, selectedDevice, interfaces);
                            async function connectToSelectedInterface() {
                                interfaceForm.removeEventListener('submit', this);
                                const index = interfaceForm.elements["interfaceIndex"].value;
                                device = await connect(new dfu.Device(selectedDevice, interfaces[index]));
                            }

                            interfaceForm.addEventListener('submit', connectToSelectedInterface);

                            interfaceDialog.addEventListener('cancel', function () {
                                interfaceDialog.removeEventListener('cancel', this);
                                interfaceForm.removeEventListener('submit', connectToSelectedInterface);
                            });

                            interfaceDialog.showModal();
                        }
                        let version = await getVersion();
                        if (version != null) {
                            pid = device.device_.productId;
                            device.firmwareVersion = version;
                            infoDisplay.textContent = infoDisplay.textContent + "Firmware version: " + device.firmwareVersion + "\n";
                            checkUpdate(pid, device.firmwareVersion);
                            showAudioDeviceSettings(pid);
                        }
                    }
                ).catch(error => {
                    statusDisplay.textContent = error;
                });
            }
        });

        /*detachButton.addEventListener('click', function() {
            if (device) {
                device.detach().then(
                    async len => {
                        let detached = false;
                        try {
                            await device.close();
                            await device.waitDisconnected(5000);
                            detached = true;
                        } catch (err) {
                            console.log("Detach failed: " + err);
                        }

                        onDisconnect();
                        device = null;
                        if (detached) {
                            // Wait a few seconds and try reconnecting
                            setTimeout(autoConnect, 5000);
                        }
                    },
                    async error => {
                        await device.close();
                        onDisconnect(error);
                        device = null;
                    }
                );
            }
        });*/

        firmwareFileField.addEventListener("change", function () {
            firmwareFile = null;
            clearReadyStatus();
            if (firmwareFileField.files.length > 0) {
                let file = firmwareFileField.files[0];
                let reader = new FileReader();
                reader.onload = function () {
                    let crcCheck = validate_crc(reader.result);
                    setLogContext(downloadLog);
                    clearLog();
                    logInfo("Selected: " + file.name);
                    if (crcCheck) {
                        logInfo("CRC ok, ready to update (CRC: " + last_crc.toString(16) + ")");
                        downloadButton.disabled = false;
                        setReadyStatus("Ready to update")
                    }
                    else {
                        logInfo("CRC mismatch, check image file");
                        downloadButton.disabled = true;
                        setReadyStatus("Unrecognized update file")
                    }
                    setLogContext(null);
                    firmwareFile = reader.result;
                };
                reader.readAsArrayBuffer(file);
            }
        });

        downloadButton.addEventListener('click', async function (event) {
            event.preventDefault();
            event.stopPropagation();
            if (!configForm.checkValidity()) {
                configForm.reportValidity();
                return false;
            }

            if (device && firmwareFile != null) {
                firmwareFileField.value = null;
                clearReadyStatus();
                setLogContext(downloadLog);
                clearLog(downloadLog);
                try {
                    let status = await device.getStatus();
                    if (status.state == dfu.dfuERROR) {
                        await device.clearStatus();
                    }
                } catch (error) {
                    device.logWarning("Failed to clear status");
                }
                await device.do_download(transferSize, firmwareFile, manifestationTolerant).then(
                    () => {
                        clearReadyStatus();
                        setReadyStatus("Update complete");
                        logInfo("Done!");
                        setLogContext(null);
                        if (!manifestationTolerant) {
                            device.waitDisconnected(5000).then(
                                dev => {
                                    onDisconnect();
                                    device = null;
                                },
                                error => {
                                    // It didn't reset and disconnect for some reason...
                                    console.log("Device unexpectedly tolerated manifestation.");
                                }
                            );
                        }
                    },
                    error => {
                        clearReadyStatus();
                        setReadyStatus("Update failed");
                        logError(error);
                        setLogContext(null);
                    }
                )
            }

            //return false;
        });

        // Check if WebUSB is available
        if (typeof navigator.usb !== 'undefined') {
            navigator.usb.addEventListener("disconnect", onUnexpectedDisconnect);
            // Try connecting automatically
            autoConnect(vid, serial);
        } else {
            statusDisplay.innerHTML = 'WebUSB not available.<br><b>Currently only Google Chrome supports the required WebUSB capabilities.</b>';
            connectButton.disabled = true;
        }
    });
})();
