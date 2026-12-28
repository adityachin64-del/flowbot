package com.flowbot.calling

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * FlowBot Calling.
 *
 * The same calling list as the web CRM, with the one thing a browser cannot do:
 * after the call, it reads Android's call log and reports whether the person
 * actually picked up. The server then does what it already does — an unanswered
 * call sends the WhatsApp follow-up, or runs the bot's flow.
 *
 * The agent taps Call and talks. Nothing else is asked of them.
 */
class MainActivity : ComponentActivity() {

    private lateinit var store: Store
    private var api by mutableStateOf(Api("https://flochatbot.com"))

    private var signedIn by mutableStateOf(false)
    private var contacts by mutableStateOf<List<Api.Contact>>(emptyList())
    private var busy by mutableStateOf(false)
    private var message by mutableStateOf("")
    private var error by mutableStateOf("")

    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted[Manifest.permission.CALL_PHONE] != true) {
            error = "Without permission to place calls, this app can only show the list."
        } else if (granted[Manifest.permission.READ_CALL_LOG] != true) {
            error = "Without access to the call log the app cannot tell whether a call was answered, " +
                "so no follow-up can be sent automatically."
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        api = Api(store.baseUrl, store.token)
        signedIn = store.token != null

        setContent {
            MaterialTheme(colorScheme = lightColorScheme()) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    if (signedIn) CallList() else SignIn()
                }
            }
        }
        if (signedIn) refresh()
    }

    /**
     * The call is over and we are back. This is where the result comes from.
     *
     * The log entry lands a beat after the call ends, so this waits for it rather
     * than reading once and treating an empty log as "nobody answered" — which
     * would message somebody who had just finished speaking to us.
     */
    override fun onResume() {
        super.onResume()
        val pending = store.pending ?: return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CALL_LOG)
            != PackageManager.PERMISSION_GRANTED
        ) {
            error = "The call finished, but the app cannot read the call log to see how it went."
            store.pending = null
            return
        }
        lifecycleScope.launch {
            busy = true
            var outcome: CallLogReader.Outcome? = null
            // Up to about eight seconds, which is far longer than the system takes
            // to write the entry. A while loop, not repeat {}: return@repeat leaves
            // the iteration, not the loop, so it would keep going after the answer.
            var attempts = 0
            while (outcome == null && attempts < 16) {
                outcome = withContext(Dispatchers.IO) {
                    CallLogReader.read(this@MainActivity, pending.number, pending.dialedAt)
                }
                if (outcome == null) delay(500)
                attempts++
            }
            val read = outcome
            if (read == null) {
                // Silence is not an answer. Leave the attempt open and let the
                // server's own timer settle it rather than inventing a result.
                error = "Could not read how that call went. It will be settled by the server shortly."
                store.pending = null
                busy = false
                return@launch
            }
            try {
                withContext(Dispatchers.IO) { api.recordOutcome(pending.callId, read.answered, read.durationSeconds) }
                message = if (read.answered) {
                    "Picked up · ${read.durationSeconds}s"
                } else {
                    "No answer — the WhatsApp follow-up has been sent."
                }
                error = ""
            } catch (e: Exception) {
                error = "Could not record that call: ${e.message}"
            }
            store.pending = null
            refreshNow()
            busy = false
        }
    }

    private fun refresh() = lifecycleScope.launch { refreshNow() }

    private suspend fun refreshNow() {
        try {
            contacts = withContext(Dispatchers.IO) { api.contacts() }
            error = ""
        } catch (e: Api.HttpError) {
            if (e.status == 401) {
                store.token = null
                signedIn = false
                error = "Your session ended. Sign in again."
            } else error = e.message ?: "Could not load the list."
        } catch (e: Exception) {
            error = e.message ?: "Could not load the list."
        }
    }

    private fun call(contact: Api.Contact) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CALL_PHONE)
            != PackageManager.PERMISSION_GRANTED
        ) {
            permissions.launch(arrayOf(Manifest.permission.CALL_PHONE, Manifest.permission.READ_CALL_LOG))
            return
        }
        lifecycleScope.launch {
            busy = true
            message = ""
            try {
                val callId = withContext(Dispatchers.IO) { api.dial(contact.id) }
                // Written down before the call starts: the dialler takes the screen
                // next, and this activity may not survive until it comes back.
                store.pending = Store.Pending(
                    callId = callId, contactId = contact.id,
                    number = contact.phone, dialedAt = System.currentTimeMillis(),
                )
                startActivity(Intent(Intent.ACTION_CALL, Uri.parse("tel:+${contact.phone.filter { it.isDigit() }}")))
            } catch (e: Exception) {
                error = e.message ?: "Could not start that call."
            }
            busy = false
        }
    }

    /* ------------------------------- screens ------------------------------- */

    @Composable
    private fun SignIn() {
        var server by remember { mutableStateOf(store.baseUrl) }
        var email by remember { mutableStateOf("") }
        var password by remember { mutableStateOf("") }

        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Spacer(Modifier.height(40.dp))
            Text("FlowBot Calling", style = MaterialTheme.typography.headlineMedium)
            Text(
                "Your calling list, with the outcome read from this phone's own call log.",
                style = MaterialTheme.typography.bodyMedium,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = server, onValueChange = { server = it },
                label = { Text("Server") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = email, onValueChange = { email = it },
                label = { Text("Email") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            )
            OutlinedTextField(
                value = password, onValueChange = { password = it },
                label = { Text("Password") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            )
            if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error)
            Button(
                onClick = {
                    lifecycleScope.launch {
                        busy = true
                        try {
                            store.baseUrl = server
                            val fresh = Api(store.baseUrl)
                            val token = withContext(Dispatchers.IO) { fresh.login(email.trim(), password) }
                            store.token = token
                            api = fresh.withToken(token)
                            signedIn = true
                            error = ""
                            refreshNow()
                            permissions.launch(arrayOf(Manifest.permission.CALL_PHONE, Manifest.permission.READ_CALL_LOG))
                        } catch (e: Exception) {
                            error = e.message ?: "Could not sign in."
                        }
                        busy = false
                    }
                },
                enabled = !busy && email.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (busy) "Signing in…" else "Sign in") }
        }
    }

    // TopAppBar is still flagged experimental in Material 3.
    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun CallList() {
        Column(modifier = Modifier.fillMaxSize()) {
            TopAppBar(
                title = { Text("Calling list") },
                actions = {
                    TextButton(onClick = { refresh() }, enabled = !busy) { Text("Refresh") }
                    TextButton(onClick = {
                        store.token = null; signedIn = false; contacts = emptyList()
                    }) { Text("Sign out") }
                },
            )
            if (busy) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            if (error.isNotBlank()) Banner(error, MaterialTheme.colorScheme.errorContainer)
            if (message.isNotBlank()) Banner(message, MaterialTheme.colorScheme.secondaryContainer)

            if (contacts.isEmpty() && !busy) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("Nothing to call. Import numbers in the web Calling CRM.")
                }
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(vertical = 12.dp),
            ) {
                items(contacts, key = { it.id }) { contact -> ContactCard(contact) }
            }
        }
    }

    @Composable
    private fun Banner(text: String, background: androidx.compose.ui.graphics.Color) {
        Surface(color = background, modifier = Modifier.fillMaxWidth()) {
            Text(text, modifier = Modifier.padding(14.dp), style = MaterialTheme.typography.bodyMedium)
        }
    }

    @Composable
    private fun ContactCard(contact: Api.Contact) {
        ElevatedCard(modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    contact.name.ifBlank { "No name" },
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                Text("+${contact.phone}", style = MaterialTheme.typography.bodyLarge)
                val detail = listOf(contact.company, contact.city).filter { it.isNotBlank() }.joinToString(" · ")
                if (detail.isNotBlank()) Text(detail, style = MaterialTheme.typography.bodySmall)
                Text(
                    "${statusLabel(contact.status)} · ${contact.attempts} ${if (contact.attempts == 1) "try" else "tries"}",
                    style = MaterialTheme.typography.bodySmall,
                )
                Button(
                    onClick = { call(contact) },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                ) { Text("Call") }
            }
        }
    }

    private fun statusLabel(status: String) = when (status) {
        "new" -> "Not called yet"
        "answered" -> "Picked up"
        "no_answer" -> "No answer"
        "callback" -> "Call back"
        "not_interested" -> "Not interested"
        "wrong_number" -> "Wrong number"
        "won" -> "Converted"
        else -> status
    }
}
